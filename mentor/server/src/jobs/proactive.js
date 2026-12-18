import cron from 'node-cron';
import db from '../db.js';
import { llmText } from '../lib/llm.js';
import { adherence } from '../lib/adherence.js';
import { listMemories } from '../lib/memory.js';
import { today } from '../lib/util.js';

const hasToday = (userId, kind) =>
  db.prepare("SELECT 1 FROM suggestions WHERE user_id=? AND kind=? AND date(created_at)=date('now')").get(userId, kind);

/** Creates a daily plan note and, if the user is behind, a re-plan nudge. Re-planning itself still needs approval in the agent. */
export async function runProactiveFor(userId, { force = false } = {}) {
  const created = [];
  const add = async (kind, text, action_goal = null) => {
    await db.prepare('INSERT INTO suggestions(user_id,kind,text,action_goal) VALUES(?,?,?,?)').run(userId, kind, text, action_goal);
    created.push(kind);
  };
  const ad = await adherence(userId);

  if (ad && ad.ratio != null && ad.ratio < 0.7 && (force || !(await hasToday(userId, 'replan')))) {
    await add('replan', `You have done ${Math.round(ad.ratio * 100)}% of the study time planned so far (${ad.logged} of ${ad.planned} min). Want a lighter, adjusted plan?`,
      `I am behind my plan (${Math.round(ad.ratio * 100)}% done). Adjust my plan to be realistic and save it as a new version.`);
  }

  if (force || !(await hasToday(userId, 'daily_plan'))) {
    const items = ad ? ad.items.filter((i) => i.date === today()) : [];
    const mem = (await listMemories(userId)).slice(0, 15).map((m) => `${m.key}: ${m.value}`).join('; ');
    let text;
    if (!items.length) {
      text = 'No sessions planned for today. Ask Mentor to build you a plan.';
    } else {
      const fallback = "Today: " + items.map((i) => `${i.topic} (${i.minutes} min)`).join(', ');
      try {
        text = await llmText(`Write a friendly 2-3 sentence morning nudge for a student. Today's sessions: ${JSON.stringify(items)}. What we know about them: ${mem || 'nothing yet'}. Be specific, no emojis.`);
      } catch { text = fallback; }
    }
    await add('daily_plan', text, items.length ? null : 'Build me a study plan for this week and save it.');
  }
  return { created };
}

export async function runProactiveForAllUsers() {
  const users = await db.prepare('SELECT id FROM users').all();
  const results = [];
  for (const user of users) {
    try {
      results.push({ userId: user.id, ...await runProactiveFor(user.id) });
    } catch (error) {
      console.error('proactive job failed', user.id, error.message);
    }
  }
  return results;
}

export function startJobs() {
  cron.schedule('0 7 * * *', () => runProactiveForAllUsers());
}
