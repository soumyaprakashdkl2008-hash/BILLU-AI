import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { createTool } from './_factory.js';
import { DATA_DIR, PROJECT_ROOT, loadJsonData, saveJsonData } from './_store.js';

const GROUP = 'Study & Learning';
const FILE = 'study.json';
const DEFAULT_DATA = {
  flashcards: [],
  topics: [],
  formulas: [],
  glossary: [],
  progressLogs: [],
};

function getStore() {
  return loadJsonData(FILE, DEFAULT_DATA);
}

async function saveStore(data) {
  return saveJsonData(FILE, data);
}

export const studyTools = [
  createTool(GROUP, {
    name: 'create_flashcard',
    description: 'Use when saving a new study flashcard with a subject/deck, question (front), and answer (back).',
    parameters: z.object({
      deck: z.string().min(1).max(60),
      front: z.string().min(1).max(1000),
      back: z.string().min(1).max(2000),
    }),
    execute: async ({ deck, front, back }) => {
      const store = getStore();
      const card = {
        id: crypto.randomUUID().slice(0, 8),
        deck: deck.trim().toLowerCase(),
        front: front.trim(),
        back: back.trim(),
        reviews: 0,
        intervalDays: 1,
        nextReviewDate: new Date().toISOString().slice(0, 10),
      };
      store.flashcards.push(card);
      await saveStore(store);
      return { status: 'success', result: card };
    },
  }),

  createTool(GROUP, {
    name: 'list_flashcards',
    description: 'Use when listing saved study flashcards, optionally filtered by deck.',
    parameters: z.object({ deck: z.string().optional() }),
    execute: ({ deck }) => {
      const store = getStore();
      const cards = deck
        ? store.flashcards.filter((c) => c.deck === deck.trim().toLowerCase())
        : store.flashcards;
      return { status: 'success', result: cards };
    },
  }),

  createTool(GROUP, {
    name: 'review_flashcard',
    description: 'Use when recording a flashcard recall score (easy, medium, hard) to schedule the next review.',
    parameters: z.object({
      id: z.string().min(1),
      rating: z.enum(['hard', 'medium', 'easy']),
    }),
    execute: async ({ id, rating }) => {
      const store = getStore();
      const card = store.flashcards.find((c) => c.id === id);
      if (!card) return { status: 'error', message: `Flashcard "${id}" not found.` };
      card.reviews += 1;
      card.intervalDays = rating === 'hard' ? 1 : rating === 'medium' ? Math.max(2, card.intervalDays * 2) : Math.max(4, card.intervalDays * 3);
      const next = new Date();
      next.setUTCDate(next.getUTCDate() + card.intervalDays);
      card.nextReviewDate = next.toISOString().slice(0, 10);
      await saveStore(store);
      return { status: 'success', result: card };
    },
  }),

  createTool(GROUP, {
    name: 'generate_quiz_from_notes',
    description: 'Use when generating quick practice quiz questions from provided study text or a knowledge/ note file.',
    parameters: z.object({
      sourceText: z.string().optional(),
      knowledgeFile: z.string().optional(),
      count: z.number().int().min(1).max(15).optional(),
    }),
    execute: ({ sourceText, knowledgeFile, count = 5 }) => {
      let text = sourceText || '';
      if (!text && knowledgeFile) {
        const safeName = path.basename(knowledgeFile);
        const full = path.join(PROJECT_ROOT, 'knowledge', safeName);
        if (!fs.existsSync(full)) return { status: 'error', message: `Note "${safeName}" not found in knowledge/.` };
        text = fs.readFileSync(full, 'utf8');
      }
      if (!text.trim()) return { status: 'error', message: 'Provide sourceText or a valid knowledgeFile.' };
      const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 25);
      const questions = sentences.slice(0, count).map((s, idx) => {
        const words = s.split(/\s+/);
        const target = words.find((w) => w.replace(/[^a-zA-Z]/g, '').length >= 5) || words[Math.floor(words.length / 2)] || words[0];
        const cleanAnswer = target.replace(/[.,!?;:"'()]/g, '');
        return {
          number: idx + 1,
          prompt: s.replace(target, '_____'),
          answer: cleanAnswer,
        };
      });
      return { status: 'success', result: questions };
    },
  }),

  createTool(GROUP, {
    name: 'schedule_spaced_repetition',
    description: 'Use when computing optimal spaced-repetition review dates for a topic learned on a given date.',
    parameters: z.object({
      topic: z.string().min(1),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      intervalsDays: z.array(z.number().int().positive()).optional(),
    }),
    execute: ({ topic, startDate, intervalsDays = [1, 3, 7, 14, 30] }) => {
      const base = startDate ? new Date(`${startDate}T00:00:00Z`) : new Date();
      const schedule = intervalsDays.map((d) => {
        const dt = new Date(base);
        dt.setUTCDate(dt.getUTCDate() + d);
        return { dayOffset: d, reviewDate: dt.toISOString().slice(0, 10) };
      });
      return { status: 'success', result: { topic, schedule } };
    },
  }),

  createTool(GROUP, {
    name: 'build_pomodoro_plan',
    description: 'Use when creating a structured Pomodoro focus/break session plan for a study duration.',
    parameters: z.object({
      totalMinutes: z.number().int().min(25).max(720),
      focusMinutes: z.number().int().min(15).max(90).optional(),
      shortBreakMinutes: z.number().int().min(3).max(20).optional(),
    }),
    execute: ({ totalMinutes, focusMinutes = 25, shortBreakMinutes = 5 }) => {
      const sessions = [];
      let remaining = totalMinutes;
      let cycle = 1;
      while (remaining >= focusMinutes) {
        sessions.push({ cycle, type: 'focus', minutes: focusMinutes });
        remaining -= focusMinutes;
        if (remaining >= shortBreakMinutes) {
          const brk = cycle % 4 === 0 && remaining >= shortBreakMinutes * 3 ? shortBreakMinutes * 3 : shortBreakMinutes;
          sessions.push({ cycle, type: cycle % 4 === 0 ? 'long_break' : 'short_break', minutes: brk });
          remaining -= brk;
        }
        cycle += 1;
      }
      return { status: 'success', result: { totalFocusBlocks: cycle - 1, unusedMinutes: remaining, sessions } };
    },
  }),

  createTool(GROUP, {
    name: 'build_study_timetable',
    description: 'Use when allocating daily study hours across subjects weighted by upcoming exam dates.',
    parameters: z.object({
      dailyHours: z.number().positive().max(16),
      subjects: z.array(z.object({ name: z.string().min(1), examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })).min(1),
      todayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    execute: ({ dailyHours, subjects, todayDate }) => {
      const now = todayDate ? new Date(`${todayDate}T00:00:00Z`) : new Date();
      const weighted = subjects.map((s) => {
        const diffDays = Math.max(1, Math.ceil((new Date(`${s.examDate}T00:00:00Z`) - now) / 86400000));
        return { ...s, daysLeft: diffDays, weight: 1 / diffDays };
      });
      const totalWeight = weighted.reduce((a, b) => a + b.weight, 0);
      const timetable = weighted
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .map((s) => ({
          subject: s.name,
          examDate: s.examDate,
          daysLeft: s.daysLeft,
          hoursPerDay: Math.round(((s.weight / totalWeight) * dailyHours) * 100) / 100,
        }));
      return { status: 'success', result: timetable };
    },
  }),

  createTool(GROUP, {
    name: 'exam_countdown',
    description: 'Use when calculating days remaining until an exam and classifying urgency.',
    parameters: z.object({
      subject: z.string().min(1),
      examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    execute: ({ subject, examDate, fromDate }) => {
      const target = new Date(`${examDate}T00:00:00Z`);
      const now = fromDate ? new Date(`${fromDate}T00:00:00Z`) : new Date();
      const daysLeft = Math.ceil((target - now) / 86400000);
      const urgency = daysLeft <= 3 ? 'critical' : daysLeft <= 14 ? 'high' : 'normal';
      return { status: 'success', result: { subject, examDate, daysLeft, urgency } };
    },
  }),

  createTool(GROUP, {
    name: 'manage_topic_checklist',
    description: 'Use when adding, completing, or listing syllabus topics in your study checklist.',
    parameters: z.object({
      action: z.enum(['add', 'complete', 'list']),
      subject: z.string().min(1),
      topic: z.string().optional(),
    }),
    execute: async ({ action, subject, topic }) => {
      const store = getStore();
      const subj = subject.trim().toLowerCase();
      if (action === 'list') {
        return { status: 'success', result: store.topics.filter((t) => t.subject === subj) };
      }
      if (!topic) return { status: 'error', message: 'Provide a topic name.' };
      if (action === 'add') {
        const entry = { id: crypto.randomUUID().slice(0, 8), subject: subj, topic: topic.trim(), done: false };
        store.topics.push(entry);
        await saveStore(store);
        return { status: 'success', result: entry };
      }
      const item = store.topics.find((t) => t.subject === subj && t.topic.toLowerCase() === topic.trim().toLowerCase());
      if (!item) return { status: 'error', message: `Topic "${topic}" not found under "${subject}".` };
      item.done = true;
      await saveStore(store);
      return { status: 'success', result: item };
    },
  }),

  createTool(GROUP, {
    name: 'formula_sheet_store',
    description: 'Use when saving, listing, or searching math/science/data-science formulas.',
    parameters: z.object({
      action: z.enum(['save', 'list', 'search']),
      subject: z.string().optional(),
      name: z.string().optional(),
      formula: z.string().optional(),
      query: z.string().optional(),
    }),
    execute: async ({ action, subject, name, formula, query }) => {
      const store = getStore();
      if (action === 'save') {
        if (!name || !formula) return { status: 'error', message: 'Both name and formula are required.' };
        const entry = { id: crypto.randomUUID().slice(0, 8), subject: (subject || 'general').trim(), name: name.trim(), formula: formula.trim() };
        store.formulas.push(entry);
        await saveStore(store);
        return { status: 'success', result: entry };
      }
      if (action === 'search') {
        const q = (query || '').trim().toLowerCase();
        return { status: 'success', result: store.formulas.filter((f) => f.name.toLowerCase().includes(q) || f.subject.toLowerCase().includes(q)) };
      }
      return { status: 'success', result: subject ? store.formulas.filter((f) => f.subject.toLowerCase() === subject.toLowerCase()) : store.formulas };
    },
  }),

  createTool(GROUP, {
    name: 'manage_glossary',
    description: 'Use when storing a new term definition or looking up terms in your personal study glossary.',
    parameters: z.object({
      action: z.enum(['save', 'lookup', 'list']),
      term: z.string().optional(),
      definition: z.string().optional(),
    }),
    execute: async ({ action, term, definition }) => {
      const store = getStore();
      if (action === 'list') return { status: 'success', result: store.glossary };
      if (!term) return { status: 'error', message: 'Term is required.' };
      const key = term.trim().toLowerCase();
      if (action === 'lookup') {
        const found = store.glossary.find((g) => g.term.toLowerCase() === key);
        return found ? { status: 'success', result: found } : { status: 'error', message: `Term "${term}" not found.` };
      }
      if (!definition) return { status: 'error', message: 'Definition is required when saving.' };
      const existing = store.glossary.find((g) => g.term.toLowerCase() === key);
      if (existing) existing.definition = definition.trim();
      else store.glossary.push({ term: term.trim(), definition: definition.trim() });
      await saveStore(store);
      return { status: 'success', result: { term: term.trim(), definition: definition.trim() } };
    },
  }),

  createTool(GROUP, {
    name: 'summarize_note_text',
    description: 'Use when creating an extractive summary (top key sentences and keywords) of a study note.',
    parameters: z.object({ text: z.string().min(1), maxSentences: z.number().int().min(1).max(10).optional() }),
    execute: ({ text, maxSentences = 3 }) => {
      const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
      const summary = sentences.slice(0, maxSentences);
      const counts = new Map();
      for (const w of text.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length >= 4)) {
        counts.set(w, (counts.get(w) || 0) + 1);
      }
      const keywords = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w]) => w);
      return { status: 'success', result: { keyPoints: summary, keywords } };
    },
  }),

  createTool(GROUP, {
    name: 'build_revision_plan',
    description: 'Use when building a multi-day revision schedule before an exam prioritizing weak topics first.',
    parameters: z.object({
      weakTopics: z.array(z.string().min(1)).min(1),
      strongTopics: z.array(z.string()).optional(),
      daysAvailable: z.number().int().min(1).max(60),
    }),
    execute: ({ weakTopics, strongTopics = [], daysAvailable }) => {
      const queue = [...weakTopics.map((t) => `${t} (Deep practice)`), ...strongTopics.map((t) => `${t} (Quick review)`)];
      const plan = Array.from({ length: daysAvailable }, (_, i) => ({ day: i + 1, focus: [] }));
      queue.forEach((item, idx) => { plan[idx % daysAvailable].focus.push(item); });
      return { status: 'success', result: plan };
    },
  }),

  createTool(GROUP, {
    name: 'track_study_progress',
    description: 'Use when logging completed study minutes for a subject or viewing total study hours logged.',
    parameters: z.object({
      action: z.enum(['log', 'summary']),
      subject: z.string().optional(),
      minutes: z.number().int().positive().max(1440).optional(),
    }),
    execute: async ({ action, subject, minutes }) => {
      const store = getStore();
      if (action === 'log') {
        if (!subject || !minutes) return { status: 'error', message: 'Subject and minutes are required.' };
        const entry = { subject: subject.trim(), minutes, date: new Date().toISOString().slice(0, 10) };
        store.progressLogs.push(entry);
        await saveStore(store);
        return { status: 'success', result: entry };
      }
      const bySubject = {};
      let totalMinutes = 0;
      for (const l of store.progressLogs) {
        totalMinutes += l.minutes;
        bySubject[l.subject] = (bySubject[l.subject] || 0) + l.minutes;
      }
      return { status: 'success', result: { totalMinutes, totalHours: Math.round((totalMinutes / 60) * 100) / 100, bySubject } };
    },
  }),

  createTool(GROUP, {
    name: 'calculate_gpa_percentage',
    description: 'Use when computing weighted GPA (out of 10 or 4) and overall percentage from course grades.',
    parameters: z.object({
      courses: z.array(z.object({
        name: z.string().optional(),
        credits: z.number().positive(),
        gradePoint: z.number().min(0).max(10),
        maxScale: z.number().positive().optional(),
      })).min(1),
    }),
    execute: ({ courses }) => {
      const totalCredits = courses.reduce((s, c) => s + c.credits, 0);
      const weightedPoints = courses.reduce((s, c) => s + c.credits * c.gradePoint, 0);
      const gpa = Math.round((weightedPoints / totalCredits) * 100) / 100;
      const scale = courses[0].maxScale || (gpa <= 4 ? 4 : 10);
      const approxPercentage = Math.round((gpa / scale) * 1000) / 10;
      return { status: 'success', result: { totalCredits, gpa, scale, approxPercentage } };
    },
  }),
];
