import crypto from 'node:crypto';
import { z } from 'zod';
import { createTool, requireConfirm } from './_factory.js';
import { loadJsonData, saveJsonData } from './_store.js';

const GROUP = 'Notes & To-Do';
const FILE = 'notes_todos.json';
const DEFAULT_DATA = { notes: [], tasks: [] };

function getStore(options) {
  return loadJsonData(FILE, DEFAULT_DATA, options);
}

async function saveStore(data, options) {
  return saveJsonData(FILE, data, options);
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export const notesTools = [
  createTool(GROUP, {
    name: 'add_note',
    description: 'Use when saving a new quick note with an optional title and tags.',
    parameters: z.object({
      title: z.string().min(1).max(120),
      content: z.string().min(1).max(5000),
      tags: z.array(z.string().min(1).max(30)).optional(),
    }),
    execute: async ({ title, content, tags = [] }) => {
      const store = getStore();
      const note = {
        id: crypto.randomUUID().slice(0, 8),
        title: title.trim(),
        content: content.trim(),
        tags: [...new Set(tags.map((t) => t.trim().toLowerCase()))],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      store.notes.push(note);
      await saveStore(store);
      return { status: 'success', result: note };
    },
  }),

  createTool(GROUP, {
    name: 'list_notes',
    description: 'Use when listing all saved notes.',
    parameters: z.object({
      limit: z.number().int().positive().max(100).optional(),
    }),
    execute: ({ limit = 50 }) => {
      const store = getStore();
      return { status: 'success', result: store.notes.slice(-limit).reverse() };
    },
  }),

  createTool(GROUP, {
    name: 'edit_note',
    description: 'Use when updating the title or content of an existing note by ID.',
    parameters: z.object({
      id: z.string().min(1),
      title: z.string().min(1).max(120).optional(),
      content: z.string().min(1).max(5000).optional(),
    }),
    execute: async ({ id, title, content }) => {
      const store = getStore();
      const note = store.notes.find((n) => n.id === id);
      if (!note) return { status: 'error', message: `Note "${id}" not found.` };
      if (title) note.title = title.trim();
      if (content) note.content = content.trim();
      note.updatedAt = new Date().toISOString();
      await saveStore(store);
      return { status: 'success', result: note };
    },
  }),

  createTool(GROUP, {
    name: 'delete_note',
    description: 'Use when deleting a saved note by ID after confirming with the user.',
    parameters: z.object({
      id: z.string().min(1),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ id, confirm }) => {
      const guard = requireConfirm(confirm, `deleting note "${id}"`);
      if (guard) return guard;
      const store = getStore();
      const idx = store.notes.findIndex((n) => n.id === id);
      if (idx === -1) return { status: 'error', message: `Note "${id}" not found.` };
      const [removed] = store.notes.splice(idx, 1);
      await saveStore(store);
      return { status: 'success', result: { deleted: removed.id, title: removed.title } };
    },
  }),

  createTool(GROUP, {
    name: 'search_notes',
    description: 'Use when searching saved notes by keyword across titles, content, and tags.',
    parameters: z.object({
      query: z.string().min(1).max(200),
    }),
    execute: ({ query }) => {
      const q = query.trim().toLowerCase();
      const store = getStore();
      const matches = store.notes.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          n.tags.some((t) => t.includes(q))
      );
      return { status: 'success', result: matches };
    },
  }),

  createTool(GROUP, {
    name: 'add_task',
    description: 'Use when adding a new to-do task with optional priority and due date (YYYY-MM-DD).',
    parameters: z.object({
      title: z.string().min(1).max(200),
      priority: z.enum(['low', 'medium', 'high']).optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    execute: async ({ title, priority = 'medium', dueDate = null }) => {
      const store = getStore();
      const task = {
        id: crypto.randomUUID().slice(0, 8),
        title: title.trim(),
        priority,
        dueDate,
        done: false,
        createdAt: new Date().toISOString(),
      };
      store.tasks.push(task);
      await saveStore(store);
      return { status: 'success', result: task };
    },
  }),

  createTool(GROUP, {
    name: 'list_tasks',
    description: 'Use when listing to-do tasks filtered by pending, completed, or all.',
    parameters: z.object({
      filter: z.enum(['all', 'pending', 'done']).optional(),
    }),
    execute: ({ filter = 'all' }) => {
      const store = getStore();
      const list = store.tasks.filter((t) =>
        filter === 'all' ? true : filter === 'done' ? t.done : !t.done
      );
      return { status: 'success', result: list };
    },
  }),

  createTool(GROUP, {
    name: 'complete_task',
    description: 'Use when marking a to-do task as completed by ID.',
    parameters: z.object({
      id: z.string().min(1),
    }),
    execute: async ({ id }) => {
      const store = getStore();
      const task = store.tasks.find((t) => t.id === id);
      if (!task) return { status: 'error', message: `Task "${id}" not found.` };
      task.done = true;
      task.completedAt = new Date().toISOString();
      await saveStore(store);
      return { status: 'success', result: task };
    },
  }),

  createTool(GROUP, {
    name: 'delete_task',
    description: 'Use when deleting a to-do task by ID after user confirmation.',
    parameters: z.object({
      id: z.string().min(1),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ id, confirm }) => {
      const guard = requireConfirm(confirm, `deleting task "${id}"`);
      if (guard) return guard;
      const store = getStore();
      const idx = store.tasks.findIndex((t) => t.id === id);
      if (idx === -1) return { status: 'error', message: `Task "${id}" not found.` };
      const [removed] = store.tasks.splice(idx, 1);
      await saveStore(store);
      return { status: 'success', result: { deleted: removed.id, title: removed.title } };
    },
  }),

  createTool(GROUP, {
    name: 'prioritize_task',
    description: 'Use when changing a to-do task priority to low, medium, or high.',
    parameters: z.object({
      id: z.string().min(1),
      priority: z.enum(['low', 'medium', 'high']),
    }),
    execute: async ({ id, priority }) => {
      const store = getStore();
      const task = store.tasks.find((t) => t.id === id);
      if (!task) return { status: 'error', message: `Task "${id}" not found.` };
      task.priority = priority;
      await saveStore(store);
      return { status: 'success', result: task };
    },
  }),

  createTool(GROUP, {
    name: 'add_note_tag',
    description: 'Use when adding a tag label to an existing note.',
    parameters: z.object({
      id: z.string().min(1),
      tag: z.string().min(1).max(30),
    }),
    execute: async ({ id, tag }) => {
      const store = getStore();
      const note = store.notes.find((n) => n.id === id);
      if (!note) return { status: 'error', message: `Note "${id}" not found.` };
      const clean = tag.trim().toLowerCase();
      if (!note.tags.includes(clean)) note.tags.push(clean);
      await saveStore(store);
      return { status: 'success', result: note };
    },
  }),

  createTool(GROUP, {
    name: 'list_notes_by_tag',
    description: 'Use when filtering saved notes that contain a specific tag.',
    parameters: z.object({
      tag: z.string().min(1).max(30),
    }),
    execute: ({ tag }) => {
      const clean = tag.trim().toLowerCase();
      const store = getStore();
      const matches = store.notes.filter((n) => n.tags.includes(clean));
      return { status: 'success', result: matches };
    },
  }),

  createTool(GROUP, {
    name: 'set_task_due_date',
    description: 'Use when assigning or updating a due date (YYYY-MM-DD) on a to-do task.',
    parameters: z.object({
      id: z.string().min(1),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    execute: async ({ id, dueDate }) => {
      const store = getStore();
      const task = store.tasks.find((t) => t.id === id);
      if (!task) return { status: 'error', message: `Task "${id}" not found.` };
      task.dueDate = dueDate;
      await saveStore(store);
      return { status: 'success', result: task };
    },
  }),

  createTool(GROUP, {
    name: 'list_overdue_tasks',
    description: 'Use when checking which incomplete tasks have a due date earlier than today.',
    parameters: z.object({}),
    execute: () => {
      const today = todayIso();
      const store = getStore();
      const overdue = store.tasks.filter((t) => !t.done && t.dueDate && t.dueDate < today);
      return { status: 'success', result: { today, overdue } };
    },
  }),

  createTool(GROUP, {
    name: 'daily_notes_todo_summary',
    description: 'Use when generating a daily overview of note counts, pending tasks, high-priority tasks, and overdue tasks.',
    parameters: z.object({}),
    execute: () => {
      const today = todayIso();
      const store = getStore();
      const pending = store.tasks.filter((t) => !t.done);
      return {
        status: 'success',
        result: {
          date: today,
          totalNotes: store.notes.length,
          totalTasks: store.tasks.length,
          pendingCount: pending.length,
          completedCount: store.tasks.length - pending.length,
          highPriorityPending: pending.filter((t) => t.priority === 'high'),
          dueToday: pending.filter((t) => t.dueDate === today),
          overdue: pending.filter((t) => t.dueDate && t.dueDate < today),
        },
      };
    },
  }),
];
