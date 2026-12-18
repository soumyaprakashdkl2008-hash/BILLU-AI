import { z } from 'zod';
import {
  createEmptyProfile,
  deleteProfileField,
  loadProfile,
  normalizeProfile,
  PROFILE_FIELDS,
  saveProfile,
  updateProfileField,
} from '../memory.js';
import { createTool, requireConfirm } from './_factory.js';

const GROUP = 'Memory & Profile';

export const memoryTools = [
  createTool(GROUP, {
    name: 'save_user_info',
    description: 'Use when saving a new user profile detail such as name, interests, goals, learningStyle, language, or currentProjects.',
    parameters: z.object({
      key: z.string().min(1).max(60).describe(`Field name, e.g. ${PROFILE_FIELDS.join(', ')}`),
      value: z.string().min(1).max(500).describe('Value to store'),
    }),
    execute: async ({ key, value }, ctx) => {
      const res = await updateProfileField(ctx?.userId || 'user1', key, value);
      return { status: 'success', result: { key: res.key, value: res.value } };
    },
  }),

  createTool(GROUP, {
    name: 'get_user_info',
    description: 'Use when reading everything currently saved in the user profile.',
    parameters: z.object({}),
    execute: (_input, ctx) => {
      const profile = loadProfile(ctx?.userId || 'user1');
      return { status: 'success', result: profile };
    },
  }),

  createTool(GROUP, {
    name: 'update_user_info',
    description: 'Use when updating or replacing an existing user profile field with a new value.',
    parameters: z.object({
      key: z.string().min(1).max(60).describe('Profile key to update'),
      value: z.string().min(1).max(500).describe('New value'),
    }),
    execute: async ({ key, value }, ctx) => {
      const res = await updateProfileField(ctx?.userId || 'user1', key, value);
      return { status: 'success', result: { updated: res.key, value: res.value } };
    },
  }),

  createTool(GROUP, {
    name: 'delete_user_info',
    description: 'Use when deleting or clearing a specific saved detail from the user profile after confirmation.',
    parameters: z.object({
      key: z.string().min(1).max(60).describe('Profile key to delete'),
      confirm: z.boolean().optional().describe('Set true only after user confirms deletion'),
    }),
    execute: async ({ key, confirm }, ctx) => {
      const guard = requireConfirm(confirm, `deleting profile field "${key}"`);
      if (guard) return guard;
      const res = await deleteProfileField(ctx?.userId || 'user1', key);
      return { status: 'success', result: { deleted: res.deleted, key: res.key } };
    },
  }),

  createTool(GROUP, {
    name: 'list_profile_keys',
    description: 'Use when listing all profile field names and which ones currently have saved values.',
    parameters: z.object({}),
    execute: (_input, ctx) => {
      const profile = loadProfile(ctx?.userId || 'user1');
      const keys = Object.keys(profile);
      const filled = keys.filter((k) => String(profile[k] ?? '').trim() !== '');
      return { status: 'success', result: { keys, filled } };
    },
  }),

  createTool(GROUP, {
    name: 'clear_profile',
    description: 'Use when erasing all saved user profile details after explicit user confirmation.',
    parameters: z.object({
      confirm: z.boolean().optional().describe('Set true only after user confirms clearing the entire profile'),
    }),
    execute: async ({ confirm }, ctx) => {
      const guard = requireConfirm(confirm, 'clearing the entire profile');
      if (guard) return guard;
      const empty = createEmptyProfile();
      await saveProfile(ctx?.userId || 'user1', empty);
      return { status: 'success', result: empty };
    },
  }),

  createTool(GROUP, {
    name: 'export_profile',
    description: 'Use when exporting the current user profile as a formatted JSON string for backup.',
    parameters: z.object({}),
    execute: (_input, ctx) => {
      const profile = loadProfile(ctx?.userId || 'user1');
      return { status: 'success', result: JSON.stringify(profile, null, 2) };
    },
  }),

  createTool(GROUP, {
    name: 'import_profile',
    description: 'Use when importing profile fields from a JSON string after confirming overwrite.',
    parameters: z.object({
      jsonText: z.string().min(2).describe('JSON object of profile fields'),
      confirm: z.boolean().optional().describe('Set true only after user confirms importing over current profile'),
    }),
    execute: async ({ jsonText, confirm }, ctx) => {
      const guard = requireConfirm(confirm, 'overwriting profile with imported JSON');
      if (guard) return guard;
      const parsed = JSON.parse(jsonText);
      const normalized = normalizeProfile(parsed);
      await saveProfile(ctx?.userId || 'user1', normalized);
      return { status: 'success', result: normalized };
    },
  }),

  createTool(GROUP, {
    name: 'set_preference',
    description: 'Use when saving a specific user preference such as theme, explanation_depth, or study_time.',
    parameters: z.object({
      preference: z.string().min(1).max(60).describe('Preference name'),
      value: z.string().min(1).max(300).describe('Preference value'),
    }),
    execute: async ({ preference, value }, ctx) => {
      const userId = ctx?.userId || 'user1';
      const current = { ...loadProfile(userId) };
      const prefs = { ...(current.preferences && typeof current.preferences === 'object' ? current.preferences : {}) };
      prefs[preference] = value;
      current.preferences = prefs;
      await saveProfile(userId, current);
      return { status: 'success', result: { preference, value } };
    },
  }),

  createTool(GROUP, {
    name: 'get_preference',
    description: 'Use when reading a previously saved user preference by name.',
    parameters: z.object({
      preference: z.string().min(1).max(60).describe('Preference name to look up'),
    }),
    execute: ({ preference }, ctx) => {
      const profile = loadProfile(ctx?.userId || 'user1');
      const prefs = profile.preferences && typeof profile.preferences === 'object' ? profile.preferences : {};
      const found = Object.prototype.hasOwnProperty.call(prefs, preference);
      return {
        status: 'success',
        result: { preference, found, value: found ? prefs[preference] : null },
      };
    },
  }),
];
