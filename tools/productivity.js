import crypto from 'node:crypto';
import { z } from 'zod';
import { createTool } from './_factory.js';
import { loadJsonData, saveJsonData } from './_store.js';

const GROUP = 'Productivity & Planning';
const FILE = 'productivity.json';
const DEFAULT_DATA = { goals: [], habits: [], focusLogs: [], dailyPlans: [] };

const getStore = () => loadJsonData(FILE, DEFAULT_DATA);
const saveStore = (d) => saveJsonData(FILE, d);

export const productivityTools = [
  createTool(GROUP, {
    name: 'track_goal',
    description: 'Use when adding a personal goal, updating its progress percentage, or listing goals.',
    parameters: z.object({
      action: z.enum(['add', 'update', 'list']),
      title: z.string().optional(),
      progress: z.number().min(0).max(100).optional(),
    }),
    execute: async ({ action, title, progress }) => {
      const store = getStore();
      if (action === 'list') return { status: 'success', result: store.goals };
      if (!title) return { status: 'error', message: 'Goal title is required.' };
      const clean = title.trim();
      if (action === 'add') {
        const g = { id: crypto.randomUUID().slice(0, 8), title: clean, progress: progress ?? 0 };
        store.goals.push(g);
        await saveStore(store);
        return { status: 'success', result: g };
      }
      const existing = store.goals.find((g) => g.title.toLowerCase() === clean.toLowerCase());
      if (!existing) return { status: 'error', message: `Goal "${clean}" not found.` };
      existing.progress = progress ?? 100;
      await saveStore(store);
      return { status: 'success', result: existing };
    },
  }),

  createTool(GROUP, {
    name: 'track_habit',
    description: 'Use when creating a daily habit, checking it off for today to grow a streak, or listing habits.',
    parameters: z.object({
      action: z.enum(['add', 'checkin', 'list']),
      name: z.string().optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    execute: async ({ action, name, date }) => {
      const store = getStore();
      if (action === 'list') return { status: 'success', result: store.habits };
      if (!name) return { status: 'error', message: 'Habit name is required.' };
      const clean = name.trim();
      if (action === 'add') {
        const h = { name: clean, checkins: [], streak: 0 };
        store.habits.push(h);
        await saveStore(store);
        return { status: 'success', result: h };
      }
      const habit = store.habits.find((h) => h.name.toLowerCase() === clean.toLowerCase());
      if (!habit) return { status: 'error', message: `Habit "${clean}" not found.` };
      const day = date || new Date().toISOString().slice(0, 10);
      if (!habit.checkins.includes(day)) {
        habit.checkins.push(day);
        habit.streak += 1;
        await saveStore(store);
      }
      return { status: 'success', result: habit };
    },
  }),

  createTool(GROUP, {
    name: 'create_daily_plan',
    description: 'Use when saving and structuring top priorities and tasks for today or a target date.',
    parameters: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      topPriorities: z.array(z.string().min(1)).min(1).max(5),
      secondaryTasks: z.array(z.string()).optional(),
    }),
    execute: async ({ date, topPriorities, secondaryTasks = [] }) => {
      const store = getStore();
      const plan = { date: date || new Date().toISOString().slice(0, 10), topPriorities, secondaryTasks };
      store.dailyPlans.push(plan);
      await saveStore(store);
      return { status: 'success', result: plan };
    },
  }),

  createTool(GROUP, {
    name: 'build_time_blocks',
    description: 'Use when turning a list of tasks with durations into a timed daily schedule starting at HH:MM.',
    parameters: z.object({
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
      tasks: z.array(z.object({ title: z.string().min(1), minutes: z.number().int().positive().max(480) })).min(1),
    }),
    execute: ({ startTime, tasks }) => {
      const [hh, mm] = startTime.split(':').map(Number);
      let cur = hh * 60 + mm;
      const fmt = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const blocks = tasks.map((t) => {
        const start = fmt(cur);
        cur += t.minutes;
        return { title: t.title, start, end: fmt(cur), minutes: t.minutes };
      });
      return { status: 'success', result: blocks };
    },
  }),

  createTool(GROUP, {
    name: 'generate_weekly_review',
    description: 'Use when compiling a structured weekly review summary from goals, habits, and focus sessions.',
    parameters: z.object({}),
    execute: () => {
      const store = getStore();
      const totalFocusMinutes = store.focusLogs.reduce((s, l) => s + l.minutes, 0);
      return {
        status: 'success',
        result: {
          activeGoals: store.goals.length,
          completedGoals: store.goals.filter((g) => g.progress >= 100).length,
          habitsTracked: store.habits.length,
          focusSessions: store.focusLogs.length,
          totalFocusHours: Math.round((totalFocusMinutes / 60) * 100) / 100,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'prioritize_eisenhower_matrix',
    description: 'Use when sorting tasks into the 4 Eisenhower Matrix quadrants based on urgent and important flags.',
    parameters: z.object({
      items: z.array(z.object({ title: z.string().min(1), urgent: z.boolean(), important: z.boolean() })).min(1),
    }),
    execute: ({ items }) => ({
      status: 'success',
      result: {
        doNow: items.filter((i) => i.urgent && i.important).map((i) => i.title),
        schedule: items.filter((i) => !i.urgent && i.important).map((i) => i.title),
        delegate: items.filter((i) => i.urgent && !i.important).map((i) => i.title),
        eliminate: items.filter((i) => !i.urgent && !i.important).map((i) => i.title),
      },
    }),
  }),

  createTool(GROUP, {
    name: 'format_meeting_notes',
    description: 'Use when turning meeting attendees, discussion points, and action items into a clean Markdown note.',
    parameters: z.object({
      title: z.string().min(1),
      attendees: z.array(z.string()).optional(),
      notes: z.array(z.string().min(1)).min(1),
      actionItems: z.array(z.string()).optional(),
    }),
    execute: ({ title, attendees = [], notes, actionItems = [] }) => {
      const md = [
        `# ${title}`,
        attendees.length ? `**Attendees:** ${attendees.join(', ')}` : '',
        '## Notes',
        ...notes.map((n) => `- ${n}`),
        actionItems.length ? '## Action Items\n' + actionItems.map((a) => `- [ ] ${a}`).join('\n') : '',
      ].filter(Boolean).join('\n\n');
      return { status: 'success', result: md };
    },
  }),

  createTool(GROUP, {
    name: 'evaluate_decision_matrix',
    description: 'Use when comparing options against weighted criteria to rank the best choice objectively.',
    parameters: z.object({
      weights: z.record(z.string(), z.number().positive()),
      options: z.array(z.object({ name: z.string().min(1), scores: z.record(z.string(), z.number()) })).min(1),
    }),
    execute: ({ weights, options }) => {
      const ranked = options.map((opt) => {
        let total = 0;
        for (const [k, w] of Object.entries(weights)) total += (opt.scores[k] || 0) * w;
        return { name: opt.name, weightedScore: Math.round(total * 100) / 100 };
      }).sort((a, b) => b.weightedScore - a.weightedScore);
      return { status: 'success', result: ranked };
    },
  }),

  createTool(GROUP, {
    name: 'log_focus_session',
    description: 'Use when recording a deep-work focus session with activity name and duration in minutes.',
    parameters: z.object({
      activity: z.string().min(1),
      minutes: z.number().int().positive().max(600),
    }),
    execute: async ({ activity, minutes }) => {
      const store = getStore();
      const entry = { activity: activity.trim(), minutes, timestamp: new Date().toISOString() };
      store.focusLogs.push(entry);
      await saveStore(store);
      return { status: 'success', result: entry };
    },
  }),

  createTool(GROUP, {
    name: 'plan_deadlines',
    description: 'Use when working backward from a project deadline to generate milestone target dates.',
    parameters: z.object({
      project: z.string().min(1),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      milestones: z.array(z.string().min(1)).min(1),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    execute: ({ project, dueDate, milestones, startDate }) => {
      const start = startDate ? new Date(`${startDate}T00:00:00Z`) : new Date();
      const end = new Date(`${dueDate}T00:00:00Z`);
      const totalMs = Math.max(86400000, end - start);
      const step = totalMs / milestones.length;
      const plan = milestones.map((m, idx) => {
        const dt = new Date(start.getTime() + step * (idx + 1));
        return { step: idx + 1, milestone: m, targetDate: dt.toISOString().slice(0, 10) };
      });
      return { status: 'success', result: { project, dueDate, plan } };
    },
  }),
];
