import { z } from 'zod';
import db from '../db.js';
import { today } from '../lib/util.js';
import { CATEGORIES, listMemories, upsertMemory } from '../lib/memory.js';

const planItem = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  topic: z.string().min(1),
  minutes: z.number().int().positive().max(600),
  task: z.string().min(1),
});

/**
 * Every tool: description (shown to planner), risky (needs approval),
 * late (args are generated just before running, after earlier observations exist),
 * schema (zod-validated args), run(args, {userId}).
 */
export const tools = {
  memory_read: {
    description: 'Read stored memories about the user. args: {category?: goal|preference|habit|weakness|fact}',
    schema: z.object({ category: z.enum(CATEGORIES).optional() }),
    run: async ({ category }, { userId }) => (await listMemories(userId, category)).map(({ category, key, value }) => ({ category, key, value })),
  },
  memory_write: {
    description: 'Save a durable fact about the user. args: {category, key, value}',
    schema: z.object({ category: z.enum(CATEGORIES), key: z.string().min(1).max(60), value: z.string().min(1).max(300) }),
    run: async (a, { userId }) => {
      await upsertMemory(userId, { ...a, source: 'agent' });
      return `Saved memory "${a.key}"`;
    },
  },
  progress_log: {
    description: 'Log a study session. args: {topic, minutes, score?, note?}',
    schema: z.object({ topic: z.string().min(1), minutes: z.number().int().positive(), score: z.number().optional(), note: z.string().optional() }),
    run: async (a, { userId }) => {
      await db.prepare('INSERT INTO progress_logs(user_id,topic,minutes,score,note,date) VALUES(?,?,?,?,?,?)')
        .run(userId, a.topic, a.minutes, a.score ?? null, a.note ?? null, today());
      return `Logged ${a.minutes} min on ${a.topic}`;
    },
  },
  calendar_planner: {
    description: 'Calculator: days and study hours available until a deadline. args: {examDate: "YYYY-MM-DD", hoursPerDay?: number}',
    schema: z.object({ examDate: z.string(), hoursPerDay: z.number().positive().max(16).optional() }),
    run: ({ examDate, hoursPerDay = 2 }) => {
      const days = Math.ceil((new Date(examDate) - new Date(today())) / 86400000);
      if (Number.isNaN(days)) throw Object.assign(new Error('Invalid examDate'), { noRetry: true });
      if (days < 0) throw Object.assign(new Error('examDate is in the past'), { noRetry: true });
      return { daysLeft: days, totalHours: +(days * hoursPerDay).toFixed(1), weeklyHours: +(hoursPerDay * 7).toFixed(1), hoursPerDay };
    },
  },
  web_search: {
    description: 'Search the web for study resources. args: {query}',
    schema: z.object({ query: z.string().min(2) }),
    run: async ({ query }) => {
      const key = process.env.TAVILY_API_KEY;
      if (!key) throw Object.assign(new Error('TAVILY_API_KEY not configured'), { noRetry: true });
      const r = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ query, max_results: 4 }),
      });
      if (!r.ok) throw new Error(`Search failed: HTTP ${r.status}`);
      const j = await r.json();
      return j.results.map((x) => ({ title: x.title, url: x.url, snippet: (x.content || '').slice(0, 200) }));
    },
  },
  schedule_reminder: {
    risky: true,
    late: true,
    description: 'RISKY. Create reminders. args are generated automatically after earlier steps: {reminders:[{text, dueAt (ISO datetime)}]}. Set args to {} in the plan.',
    schema: z.object({ reminders: z.array(z.object({ text: z.string().min(1), dueAt: z.string() })).min(1).max(14) }),
    run: async ({ reminders }, { userId }) => {
      const parsedDates = reminders.map((r) => {
        const ms = Date.parse(r.dueAt);
        if (Number.isNaN(ms)) throw Object.assign(new Error(`Invalid dueAt date "${r.dueAt}"`), { noRetry: true });
        return { text: r.text, iso: new Date(ms).toISOString() };
      });
      await db.transaction(async (tx) => {
        const ins = tx.prepare('INSERT INTO reminders(user_id,text,due_at) VALUES(?,?,?)');
        for (const reminder of parsedDates) await ins.run(userId, reminder.text, reminder.iso);
      });
      return `Created ${reminders.length} reminder(s)`;
    },
  },
  replace_plan: {
    risky: true,
    late: true,
    description: 'RISKY. Replace the active study plan with a new version. args are generated automatically after earlier steps: {items:[{date, topic, minutes, task}]}. Set args to {} in the plan.',
    schema: z.object({ items: z.array(planItem).min(1).max(60) }),
    run: async ({ items }, { userId }) => {
      const nextVersion = await db.transaction(async (tx) => {
        const prev = (await tx.prepare('SELECT MAX(version) v FROM plans WHERE user_id=?').get(userId)).v || 0;
        const v = prev + 1;
        await tx.prepare("UPDATE plans SET status='archived' WHERE user_id=?").run(userId);
        await tx.prepare('INSERT INTO plans(user_id,version,items_json) VALUES(?,?,?)').run(userId, v, JSON.stringify(items));
        return v;
      });
      return `Plan v${nextVersion} saved with ${items.length} sessions`;
    },
  },
  delete_memory: {
    risky: true,
    description: 'RISKY. Delete a stored memory. args: {key}',
    schema: z.object({ key: z.string().min(1) }),
    run: async ({ key }, { userId }) => {
      const r = await db.prepare('DELETE FROM memories WHERE user_id=? AND key=?').run(userId, key);
      if (!r.changes) throw Object.assign(new Error(`No memory with key "${key}"`), { noRetry: true });
      return `Deleted memory "${key}"`;
    },
  },
};

export const toolSpec = Object.entries(tools).map(([n, t]) => `- ${n}: ${t.description}`).join('\n');
