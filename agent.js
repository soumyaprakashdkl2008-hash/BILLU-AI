import { FunctionTool, LlmAgent } from '@google/adk';
import { z } from 'zod';
import {
  deleteProfileField,
  loadProfile,
  PROFILE_FIELDS,
  saveProfile,
  updateProfileField,
} from './memory.js';
import { searchKnowledge } from './knowledge.js';

// Single place for the Gemini model name (set MODEL_NAME in .env to override).
export const MODEL_NAME = process.env.MODEL_NAME || 'gemini-3.5-flash-lite';

// Re-export memory helpers so server.js and tests can share them cleanly.
export { loadProfile, saveProfile };

// Tool 1: Save a new user detail (for example name, interests, goals, learningStyle).
const saveUserInfo = new FunctionTool({
  name: 'save_user_info',
  description:
    `Save a lasting detail about the user. Prefer structured keys (${PROFILE_FIELDS.join(', ')}) when applicable. Ask the user for confirmation before saving anything sensitive.`,
  parameters: z.object({
    key: z
      .string()
      .min(1)
      .describe(`Field name, e.g. ${PROFILE_FIELDS.join(', ')}`),
    value: z.string().min(1).describe('The detail to remember'),
  }),
  execute: async ({ key, value }, toolContext) => {
    const userId = toolContext?.userId || 'user1';
    const result = await updateProfileField(userId, key, value);
    return { status: 'success', saved: { [result.key]: result.value } };
  },
});

// Tool 2: Update an existing user detail cleanly.
const updateUserInfo = new FunctionTool({
  name: 'update_user_info',
  description:
    `Update an existing detail in the user's profile (${PROFILE_FIELDS.join(', ')}, or another saved key).`,
  parameters: z.object({
    key: z.string().min(1).describe('The profile field name to update'),
    value: z.string().min(1).describe('The new value'),
  }),
  execute: async ({ key, value }, toolContext) => {
    const userId = toolContext?.userId || 'user1';
    const result = await updateProfileField(userId, key, value);
    return { status: 'updated', key: result.key, value: result.value };
  },
});

// Tool 3: Delete or clear a saved detail when the user asks to forget it.
const deleteUserInfo = new FunctionTool({
  name: 'delete_user_info',
  description: 'Remove or clear a previously saved detail from the user profile.',
  parameters: z.object({
    key: z.string().min(1).describe('The profile field name to remove'),
  }),
  execute: async ({ key }, toolContext) => {
    const userId = toolContext?.userId || 'user1';
    const result = await deleteProfileField(userId, key);
    return { status: result.deleted ? 'deleted' : 'not_found', key: result.key };
  },
});

// Tool 4: Read the full saved user profile.
const getUserInfo = new FunctionTool({
  name: 'get_user_info',
  description: 'Read all structured details currently saved about the user.',
  parameters: z.object({}),
  execute: (_input, toolContext) => {
    const userId = toolContext?.userId || 'user1';
    return { status: 'success', profile: loadProfile(userId) };
  },
});

// Tool 5: Search the local knowledge/ folder (.txt and .md files).
const searchNotes = new FunctionTool({
  name: 'search_knowledge',
  description:
    'Search the user’s local knowledge folder (.txt and .md notes, syllabus, project ideas) for relevant passages. Always call this when a question relates to their notes or study materials.',
  parameters: z.object({
    query: z.string().min(1).describe('Keywords or topic to look up in the knowledge folder'),
  }),
  execute: ({ query }) => searchKnowledge(query),
});

export const rootAgent = new LlmAgent({
  name: 'billu_ai',
  model: MODEL_NAME,
  description:
    'BILLU AI 🐱 — a friendly personal AI assistant that learns about you and searches your own notes.',
  instruction: (ctx) => {
    const profile = loadProfile(ctx?.userId || 'user1');
    const filledEntries = Object.entries(profile).filter(
      ([k, v]) => k !== 'account_provider' && String(v || '').trim() !== ''
    );
    const knownText = filledEntries.length
      ? filledEntries.map(([k, v]) => `- ${k}: ${v}`).join('\n')
      : '(No profile details saved yet. Politely ask for their name, interests, and goals.)';

    return `You are BILLU AI 🐱, a warm, clever, cat-inspired personal AI assistant helping a data science engineering student.

Current remembered profile:
${knownText}

Follow these rules in every reply:
1. Greet the user by name when their name is known.
2. Personalise your answers, tone, and examples using their saved interests, goals, learningStyle, language, and currentProjects.
3. Explain concepts simply using concrete, easy-to-follow examples. Keep answers short and clear unless the user asks for more detail.
4. Memory privacy: NEVER save sensitive details (passwords, phone numbers, home address, API keys, bank/ID numbers, or private personal info) without asking the user for explicit confirmation first. For normal study/preference details, use save_user_info or update_user_info, and use delete_user_info if they ask you to forget something.
5. Knowledge base: When the user asks about their notes, syllabus, study tips, or project ideas, ALWAYS call search_knowledge first. Quote or summarize what was found, and if nothing relevant is found, say so clearly instead of guessing.
6. If the user attaches files or documents, inspect them carefully and answer from their contents.
7. If you do not know something, admit it honestly rather than making up facts.`;
  },
  tools: [saveUserInfo, updateUserInfo, deleteUserInfo, getUserInfo, searchNotes],
});
