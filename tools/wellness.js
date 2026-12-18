import { z } from 'zod';
import { createTool } from './_factory.js';
import { loadJsonData, saveJsonData } from './_store.js';

const GROUP = 'Wellness';
const FILE = 'wellness.json';
const DEFAULT_DATA = { waterLogs: [], sleepLogs: [] };
const DISCLAIMER = 'Note: This is general wellness information only and is not medical advice.';

const JOURNAL_PROMPTS = [
  'What is one small win you had today, and why did it matter?',
  'Which task gave you energy today, and which one drained your focus?',
  'What is one thing you are grateful to learn or finish this week?',
  'If tomorrow went smoothly, what single habit would help make that happen?',
  'What is one helpful question you want to explore next in your studies?',
];

export const wellnessTools = [
  createTool(GROUP, {
    name: 'calculate_bmi',
    description: 'Use when calculating Body Mass Index (BMI) from height (cm) and weight (kg).',
    parameters: z.object({
      weightKg: z.number().positive().max(400),
      heightCm: z.number().positive().max(300),
    }),
    execute: ({ weightKg, heightCm }) => {
      const m = heightCm / 100;
      const bmi = Math.round((weightKg / (m * m)) * 10) / 10;
      const category = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal range' : bmi < 30 ? 'Overweight' : 'Obese range';
      return { status: 'success', result: { bmi, category, note: DISCLAIMER } };
    },
  }),

  createTool(GROUP, {
    name: 'track_water_intake',
    description: 'Use when logging daily water intake in ml/glasses or viewing today’s hydration total.',
    parameters: z.object({
      action: z.enum(['log', 'summary']),
      ml: z.number().int().positive().max(5000).optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    execute: async ({ action, ml, date }) => {
      const day = date || new Date().toISOString().slice(0, 10);
      const store = loadJsonData(FILE, DEFAULT_DATA);
      if (action === 'log') {
        if (!ml) return { status: 'error', message: 'Provide amount in ml (e.g. 250).' };
        store.waterLogs.push({ date: day, ml });
        await saveJsonData(FILE, store);
      }
      const totalMl = store.waterLogs.filter((w) => w.date === day).reduce((s, w) => s + w.ml, 0);
      return { status: 'success', result: { date: day, totalMl, liters: Math.round((totalMl / 1000) * 100) / 100, note: DISCLAIMER } };
    },
  }),

  createTool(GROUP, {
    name: 'log_sleep',
    description: 'Use when recording hours slept or summarizing recent sleep duration averages.',
    parameters: z.object({
      action: z.enum(['log', 'summary']),
      hours: z.number().positive().max(24).optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    execute: async ({ action, hours, date }) => {
      const store = loadJsonData(FILE, DEFAULT_DATA);
      if (action === 'log') {
        if (hours === undefined) return { status: 'error', message: 'Provide hours slept.' };
        const entry = { date: date || new Date().toISOString().slice(0, 10), hours };
        store.sleepLogs.push(entry);
        await saveJsonData(FILE, store);
        return { status: 'success', result: { ...entry, note: DISCLAIMER } };
      }
      const recent = store.sleepLogs.slice(-7);
      const avg = recent.length ? Math.round((recent.reduce((s, x) => s + x.hours, 0) / recent.length) * 10) / 10 : 0;
      return { status: 'success', result: { entries: recent.length, averageHours: avg, logs: recent, note: DISCLAIMER } };
    },
  }),

  createTool(GROUP, {
    name: 'calculate_break_reminder',
    description: 'Use when recommending screen and stretch break intervals for a continuous work or study session.',
    parameters: z.object({ workMinutes: z.number().int().min(15).max(720) }),
    execute: ({ workMinutes }) => {
      const eyeBreaks202020 = Math.floor(workMinutes / 20);
      const stretchBreaks = Math.floor(workMinutes / 50);
      return {
        status: 'success',
        result: {
          workMinutes,
          eyeBreaks20_20_20: eyeBreaks202020,
          stretchBreaks,
          suggestion: `Take ${eyeBreaks202020} quick 20-second eye breaks and ${stretchBreaks} 5-to-10 minute walk/stretch breaks.`,
          note: DISCLAIMER,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'daily_journal_prompt',
    description: 'Use when offering a calm, mood-neutral daily reflection prompt.',
    parameters: z.object({ dayIndex: z.number().int().min(0).optional() }),
    execute: ({ dayIndex }) => {
      const idx = (dayIndex ?? new Date().getUTCDate()) % JOURNAL_PROMPTS.length;
      return { status: 'success', result: { prompt: JOURNAL_PROMPTS[idx], note: DISCLAIMER } };
    },
  }),
];
