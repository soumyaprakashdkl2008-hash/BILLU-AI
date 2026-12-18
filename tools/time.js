import crypto from 'node:crypto';
import { z } from 'zod';
import { createTool, requireConfirm } from './_factory.js';
import { loadJsonData, saveJsonData } from './_store.js';

const GROUP = 'Time & Reminders';
const FILE = 'reminders.json';
const DEFAULT_DATA = { reminders: [], recurring: [] };

function parseValidDate(str) {
  const ms = Date.parse(str);
  if (Number.isNaN(ms)) throw new Error(`Invalid date "${str}". Use YYYY-MM-DD or ISO datetime.`);
  return new Date(ms);
}

export const timeTools = [
  createTool(GROUP, {
    name: 'get_current_datetime',
    description: 'Use when checking the current local or specified timezone date and time.',
    parameters: z.object({
      timeZone: z.string().optional().describe('Optional IANA timezone, e.g. Asia/Kolkata or UTC'),
    }),
    execute: ({ timeZone }) => {
      const now = new Date();
      const formatted = timeZone
        ? new Intl.DateTimeFormat('en-CA', {
            timeZone,
            dateStyle: 'full',
            timeStyle: 'long',
          }).format(now)
        : now.toString();
      return { status: 'success', result: { iso: now.toISOString(), formatted, timeZone: timeZone || 'local' } };
    },
  }),

  createTool(GROUP, {
    name: 'convert_timezone',
    description: 'Use when converting a date/time string into a target IANA timezone.',
    parameters: z.object({
      dateTime: z.string().min(4).describe('ISO date/time string, e.g. 2026-12-18T10:00:00Z'),
      toTimeZone: z.string().min(2).describe('Target IANA timezone, e.g. America/New_York'),
    }),
    execute: ({ dateTime, toTimeZone }) => {
      const dt = parseValidDate(dateTime);
      const formatted = new Intl.DateTimeFormat('en-US', {
        timeZone: toTimeZone,
        dateStyle: 'medium',
        timeStyle: 'long',
      }).format(dt);
      return { status: 'success', result: { input: dt.toISOString(), toTimeZone, formatted } };
    },
  }),

  createTool(GROUP, {
    name: 'date_difference',
    description: 'Use when finding the exact number of days and hours between two dates.',
    parameters: z.object({
      startDate: z.string().min(4),
      endDate: z.string().min(4),
    }),
    execute: ({ startDate, endDate }) => {
      const a = parseValidDate(startDate);
      const b = parseValidDate(endDate);
      const diffMs = b.getTime() - a.getTime();
      return {
        status: 'success',
        result: {
          days: Math.round((diffMs / 86400000) * 100) / 100,
          hours: Math.round((diffMs / 3600000) * 100) / 100,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'add_days_to_date',
    description: 'Use when adding or subtracting a number of days from a given date.',
    parameters: z.object({
      date: z.string().min(4),
      days: z.number().int().min(-36500).max(36500),
    }),
    execute: ({ date, days }) => {
      const dt = parseValidDate(date);
      dt.setUTCDate(dt.getUTCDate() + days);
      return { status: 'success', result: { date: dt.toISOString().slice(0, 10), iso: dt.toISOString() } };
    },
  }),

  createTool(GROUP, {
    name: 'get_weekday',
    description: 'Use when finding which day of the week a specific date falls on.',
    parameters: z.object({
      date: z.string().min(4),
    }),
    execute: ({ date }) => {
      const dt = parseValidDate(date);
      const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(dt);
      return { status: 'success', result: { date: dt.toISOString().slice(0, 10), weekday } };
    },
  }),

  createTool(GROUP, {
    name: 'countdown_to_date',
    description: 'Use when calculating how many days remain from today until a target date.',
    parameters: z.object({
      targetDate: z.string().min(4),
      fromDate: z.string().optional(),
    }),
    execute: ({ targetDate, fromDate }) => {
      const target = parseValidDate(targetDate);
      const now = fromDate ? parseValidDate(fromDate) : new Date();
      const daysLeft = Math.ceil((target.getTime() - now.getTime()) / 86400000);
      return {
        status: 'success',
        result: { targetDate: target.toISOString().slice(0, 10), daysLeft, isPast: daysLeft < 0 },
      };
    },
  }),

  createTool(GROUP, {
    name: 'count_working_days',
    description: 'Use when counting Monday-to-Friday working days between two dates (inclusive).',
    parameters: z.object({
      startDate: z.string().min(4),
      endDate: z.string().min(4),
    }),
    execute: ({ startDate, endDate }) => {
      let a = parseValidDate(startDate);
      let b = parseValidDate(endDate);
      if (a > b) [a, b] = [b, a];
      const cur = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate()));
      const end = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()));
      let workdays = 0;
      while (cur <= end) {
        const day = cur.getUTCDay();
        if (day !== 0 && day !== 6) workdays++;
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      return { status: 'success', result: { workingDays: workdays } };
    },
  }),

  createTool(GROUP, {
    name: 'create_reminder',
    description: 'Use when creating a one-time reminder with text and a due date/time.',
    parameters: z.object({
      text: z.string().min(1).max(300),
      dueAt: z.string().min(4),
    }),
    execute: async ({ text, dueAt }) => {
      const dt = parseValidDate(dueAt);
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const item = { id: crypto.randomUUID().slice(0, 8), text: text.trim(), dueAt: dt.toISOString() };
      store.reminders.push(item);
      await saveJsonData(FILE, store);
      return { status: 'success', result: item };
    },
  }),

  createTool(GROUP, {
    name: 'list_reminders',
    description: 'Use when listing all saved one-time reminders sorted by due time.',
    parameters: z.object({}),
    execute: () => {
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const sorted = [...store.reminders].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
      return { status: 'success', result: sorted };
    },
  }),

  createTool(GROUP, {
    name: 'delete_reminder',
    description: 'Use when deleting a saved one-time reminder by ID after user confirmation.',
    parameters: z.object({
      id: z.string().min(1),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ id, confirm }) => {
      const guard = requireConfirm(confirm, `deleting reminder "${id}"`);
      if (guard) return guard;
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const idx = store.reminders.findIndex((r) => r.id === id);
      if (idx === -1) return { status: 'error', message: `Reminder "${id}" not found.` };
      const [removed] = store.reminders.splice(idx, 1);
      await saveJsonData(FILE, store);
      return { status: 'success', result: removed };
    },
  }),

  createTool(GROUP, {
    name: 'create_recurring_reminder',
    description: 'Use when saving a repeating reminder (daily, weekly, or monthly).',
    parameters: z.object({
      text: z.string().min(1).max(300),
      frequency: z.enum(['daily', 'weekly', 'monthly']),
      time: z.string().regex(/^\d{2}:\d{2}$/).describe('24-hour HH:MM time'),
    }),
    execute: async ({ text, frequency, time }) => {
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const item = { id: crypto.randomUUID().slice(0, 8), text: text.trim(), frequency, time };
      store.recurring.push(item);
      await saveJsonData(FILE, store);
      return { status: 'success', result: item };
    },
  }),

  createTool(GROUP, {
    name: 'list_recurring_reminders',
    description: 'Use when listing all repeating reminders.',
    parameters: z.object({}),
    execute: () => {
      const store = loadJsonData(FILE, DEFAULT_DATA);
      return { status: 'success', result: store.recurring };
    },
  }),

  createTool(GROUP, {
    name: 'delete_recurring_reminder',
    description: 'Use when deleting a repeating reminder by ID after user confirmation.',
    parameters: z.object({
      id: z.string().min(1),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ id, confirm }) => {
      const guard = requireConfirm(confirm, `deleting recurring reminder "${id}"`);
      if (guard) return guard;
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const idx = store.recurring.findIndex((r) => r.id === id);
      if (idx === -1) return { status: 'error', message: `Recurring reminder "${id}" not found.` };
      const [removed] = store.recurring.splice(idx, 1);
      await saveJsonData(FILE, store);
      return { status: 'success', result: removed };
    },
  }),

  createTool(GROUP, {
    name: 'get_week_number',
    description: 'Use when finding the ISO week number (1-53) for a date.',
    parameters: z.object({
      date: z.string().min(4),
    }),
    execute: ({ date }) => {
      const dt = parseValidDate(date);
      const d = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
      const dayNum = d.getUTCDay() || 7;
      d.setUTCDate(d.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
      const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
      return { status: 'success', result: { year: d.getUTCFullYear(), week } };
    },
  }),

  createTool(GROUP, {
    name: 'calculate_age',
    description: 'Use when calculating exact age in years, months, and days from a birth date.',
    parameters: z.object({
      birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    execute: ({ birthDate, asOfDate }) => {
      const birth = parseValidDate(birthDate);
      const ref = asOfDate ? parseValidDate(asOfDate) : new Date();
      if (birth > ref) return { status: 'error', message: 'Birth date cannot be in the future.' };
      let years = ref.getUTCFullYear() - birth.getUTCFullYear();
      let months = ref.getUTCMonth() - birth.getUTCMonth();
      let days = ref.getUTCDate() - birth.getUTCDate();
      if (days < 0) {
        months -= 1;
        days += new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), 0)).getUTCDate();
      }
      if (months < 0) {
        years -= 1;
        months += 12;
      }
      return { status: 'success', result: { years, months, days } };
    },
  }),
];
