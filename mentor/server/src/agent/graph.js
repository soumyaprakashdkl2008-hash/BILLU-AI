import { StateGraph, Annotation, START, END, MemorySaver, interrupt } from '@langchain/langgraph';
import db from '../db.js';
import { llmJSON, llmText } from '../lib/llm.js';
import { today, sleep } from '../lib/util.js';
import { listMemories, upsertMemory, CATEGORIES } from '../lib/memory.js';
import { adherence } from '../lib/adherence.js';
import { tools, toolSpec } from './tools.js';

const T = (type, data = {}) => ({ type, ts: Date.now(), ...data });
const concat = { reducer: (a, b) => a.concat(b), default: () => [] };

const State = Annotation.Root({
  userId: Annotation(), goal: Annotation(), memories: Annotation(), progress: Annotation(),
  planSummary: Annotation(), plan: Annotation(), idx: Annotation(), replans: Annotation(),
  asks: Annotation(), question: Annotation(), failures: Annotation(), final: Annotation(), needReplan: Annotation(),
  observations: Annotation(concat), trace: Annotation(concat),
});

// ---------- routing ----------
function nextRoute(s) {
  if (s.idx >= s.plan.length) return 'finalize';
  const step = s.plan[s.idx];
  const tool = tools[step.tool];
  if (tool.late && !step.bound) return 'bind';
  if (tool.risky && !step.approved) return 'approval';
  return 'executor';
}

// ---------- nodes ----------
async function loadContext(s) {
  const mem = (await listMemories(s.userId)).slice(0, 30);
  const since = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
  const logs = await db.prepare('SELECT topic, minutes, score, date FROM progress_logs WHERE user_id=? AND date>=? ORDER BY date DESC LIMIT 40').all(s.userId, since);
  const ad = await adherence(s.userId);
  const planSummary = ad
    ? `Active plan v${ad.version}: planned ${ad.planned} min so far, logged ${ad.logged} min (${Math.round((ad.ratio ?? 0) * 100)}%).`
    : 'No active plan yet.';
  return {
    memories: mem.map((m) => `[${m.category}] ${m.key}: ${m.value}`),
    progress: logs.map((l) => `${l.date} ${l.topic} ${l.minutes}min${l.score != null ? ` score ${l.score}` : ''}`),
    planSummary,
    trace: [T('memory', { text: `Loaded ${mem.length} memories and ${logs.length} recent sessions. ${planSummary}`, items: mem.map((m) => `${m.key}: ${m.value}`) })],
  };
}

async function planner(s) {
  const done = s.observations.map((o) => `${o.tool}(${JSON.stringify(o.args)}) -> ${o.ok ? JSON.stringify(o.output) : 'FAILED: ' + o.output}`);
  const prompt = `You are the planner of Mentor, a personal study-coach agent. Today is ${today()}.

USER MEMORY:
${s.memories.join('\n') || '(empty)'}

RECENT PROGRESS (14 days):
${s.progress.join('\n') || '(none)'}
${s.planSummary}

TOOLS:
${toolSpec}

GOAL: ${s.goal}
${done.length ? `\nSTEPS ALREADY DONE (plan only what is still needed):\n${done.join('\n')}` : ''}
${s.failures?.length ? `\nFAILED STEPS (avoid repeating them): ${s.failures.join('; ')}` : ''}

Rules:
- Personalise using the memory (exam dates, best study time, weak topics, daily hours).
- Max 6 steps. Use the cheapest tools that work. Use calendar_planner for date maths.
- Only use RISKY tools (schedule_reminder, replace_plan, delete_memory) if the goal implies saving a plan, reminders or deleting memory.
- Late-bound tools (schedule_reminder, replace_plan) must have args {}.
- If an essential fact is missing from memory and the goal (for example the exam date) ${s.asks >= 2 ? 'DO NOT ask; make a sensible assumption.' : 'return a question instead of steps.'}
Return ONLY JSON: {"question": null | "text", "steps": [{"tool": "name", "args": {}, "why": "short reason"}]}`;
  const out = await llmJSON(prompt);
  if (out.question && s.asks < 2) {
    return { question: out.question, needReplan: false, trace: [T('plan', { text: 'Missing information, need to ask the user.', question: out.question })] };
  }
  const steps = (out.steps || []).filter((x) => tools[x.tool]).slice(0, 6).map((x) => ({ tool: x.tool, args: x.args || {}, why: x.why || '' }));
  return { question: null, needReplan: false, plan: steps, idx: 0, trace: [T('plan', { text: `Planned ${steps.length} step(s)`, steps })] };
}

function askUser(s) {
  const answer = interrupt({ type: 'ask', question: s.question });
  return {
    goal: `${s.goal}\nUser clarification (${s.question}): ${answer}`,
    question: null, asks: s.asks + 1,
    trace: [T('ask', { question: s.question, answer })],
  };
}

async function bind(s) {
  const step = s.plan[s.idx];
  const tool = tools[step.tool];
  const obs = s.observations.map((o) => `${o.tool} -> ${o.ok ? JSON.stringify(o.output) : 'FAILED ' + o.output}`).join('\n');
  const args = await llmJSON(`Generate the JSON arguments for the tool "${step.tool}".
Tool: ${tool.description}
Today: ${today()}. Goal: ${s.goal}
User memory:\n${s.memories.join('\n') || '(empty)'}
Recent progress:\n${s.progress.join('\n') || '(none)'}
${s.planSummary}
Observations so far:\n${obs || '(none)'}
If this is a plan, cover the next 7 days starting today, respect daily study hours and best study time from memory, prioritise weak topics and the deadline, and lighten the load if the user is behind. Dates must be YYYY-MM-DD.
Return ONLY the JSON object of arguments.`);
  const plan = s.plan.map((p, i) => (i === s.idx ? { ...p, args, bound: true } : p));
  return { plan, trace: [T('bind', { tool: step.tool, text: 'Generated arguments from earlier observations', args })] };
}

function approval(s) {
  const step = s.plan[s.idx];
  const decision = interrupt({ type: 'approval', tool: step.tool, args: step.args, why: step.why });
  if (decision?.approved) {
    return { plan: s.plan.map((p, i) => (i === s.idx ? { ...p, approved: true } : p)), trace: [T('approval', { tool: step.tool, approved: true })] };
  }
  return {
    idx: s.idx + 1,
    observations: [{ tool: step.tool, args: step.args, ok: false, output: 'Rejected by user' }],
    trace: [T('approval', { tool: step.tool, approved: false }), T('observation', { tool: step.tool, ok: false, output: 'Rejected by user, step skipped' })],
  };
}

async function executor(s) {
  const step = s.plan[s.idx];
  const tool = tools[step.tool];
  const call = T('tool_call', { tool: step.tool, args: step.args, why: step.why });
  const parsed = tool.schema.safeParse(step.args);
  let ok = true, output, attempts = 0;
  if (!parsed.success) {
    ok = false;
    output = 'Invalid arguments: ' + parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ');
  } else {
    for (attempts = 1; attempts <= 3; attempts++) {
      try { output = await tool.run(parsed.data, { userId: s.userId }); ok = true; break; }
      catch (e) {
        ok = false; output = e.message;
        if (e.noRetry) break;
        if (attempts < 3) await sleep(400 * 2 ** attempts);
      }
    }
  }
  return {
    idx: s.idx + 1,
    observations: [{ tool: step.tool, args: step.args, ok, output }],
    trace: [call, T('observation', { tool: step.tool, ok, output, attempts })],
  };
}

function reflector(s) {
  const last = s.observations[s.observations.length - 1];
  if (last && !last.ok && last.output !== 'Rejected by user') {
    if (last.tool === 'web_search') {
      return { trace: [T('reflection', { text: 'Search is unavailable. Falling back to general knowledge for resources.' })] };
    }
    if (s.replans < 1) {
      return {
        replans: s.replans + 1, needReplan: true, failures: [`${last.tool}: ${last.output}`],
        trace: [T('reflection', { text: `Step "${last.tool}" failed (${last.output}). Replanning once.`, replan: true })],
      };
    }
    return { trace: [T('reflection', { text: `Step "${last.tool}" failed again. Skipping it and continuing.` })] };
  }
  return { trace: [T('reflection', { text: last ? 'Observation is usable. Continuing.' : 'Nothing to reflect on.' })] };
}

async function finalize(s) {
  const obs = s.observations.map((o) => `${o.tool}(${JSON.stringify(o.args)}) -> ${o.ok ? JSON.stringify(o.output) : 'FAILED: ' + o.output}`).join('\n');
  const final = await llmText(`You are Mentor, a warm, concise study coach. Answer the user's goal using what the tools returned.
Goal: ${s.goal}
User memory:\n${s.memories.join('\n') || '(empty)'}
Tool results:\n${obs || '(no tools were run)'}
Be specific and personal. Mention any step that failed or was rejected. Use short paragraphs or bullet points. If you could not search the web, say resources come from general knowledge.`);

  const trace = [T('final', { text: final })];
  try {
    const ex = await llmJSON(`Extract durable facts worth remembering about the student from this exchange (goals, exam dates as YYYY-MM-DD, preferences, habits, weak topics). Skip anything temporary.
Goal: ${s.goal}
Answer: ${final}
Return ONLY JSON: {"memories":[{"category":"${CATEGORIES.join('|')}","key":"short_snake_case","value":"text"}]} (max 5, empty list if nothing).`);
    const mems = (ex.memories || []).filter((m) => CATEGORIES.includes(m.category) && m.key && m.value).slice(0, 5);
    for (const memory of mems) {
      await upsertMemory(s.userId, { ...memory, source: `chat: ${s.goal.slice(0, 60)}`, confidence: 0.7 });
    }
    if (mems.length) trace.push(T('memory_update', { text: `Remembered ${mems.length} new fact(s)`, items: mems.map((m) => `${m.key}: ${m.value}`) }));
  } catch (e) {
    trace.push(T('memory_update', { text: 'Could not extract memories this time.' }));
  }
  return { final, trace };
}

// ---------- graph ----------
export const graph = new StateGraph(State)
  .addNode('load', loadContext)
  .addNode('planner', planner)
  .addNode('ask', askUser)
  .addNode('bind', bind)
  .addNode('approval', approval)
  .addNode('executor', executor)
  .addNode('reflector', reflector)
  .addNode('finalize', finalize)
  .addEdge(START, 'load')
  .addEdge('load', 'planner')
  .addConditionalEdges('planner', (s) => (s.question ? 'ask' : nextRoute(s)), ['ask', 'bind', 'approval', 'executor', 'finalize'])
  .addEdge('ask', 'planner')
  .addConditionalEdges('bind', nextRoute, ['approval', 'executor', 'finalize'])
  .addConditionalEdges('approval', nextRoute, ['approval', 'bind', 'executor', 'finalize'])
  .addEdge('executor', 'reflector')
  .addConditionalEdges('reflector', (s) => (s.needReplan ? 'planner' : nextRoute(s)), ['planner', 'bind', 'approval', 'executor', 'finalize'])
  .addEdge('finalize', END)
  .compile({ checkpointer: new MemorySaver() });
