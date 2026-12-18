import { LlmAgent } from '@google/adk';
import { getRequestOptions } from '../requestContext.js';

export const MODEL_NAME = process.env.MODEL_NAME || 'gemini-3.5-flash-lite';

const MEMORY_WRITE_TOOLS = new Set(['save_user_info', 'update_user_info', 'set_preference', 'import_profile']);
const KNOWLEDGE_READ_TOOLS = new Set(['search_knowledge_base', 'get_knowledge_document_summary', 'list_knowledge_documents']);

const SAFETY_SUFFIX =
  'For any destructive action (deleting, clearing, or overwriting), always ask the user first and pass confirm: true only after they confirm. Return to billu_ai cleanly after completing the task.';

/** Shared ADK beforeModelCallback to apply per-request model and temperature settings cleanly. */
export function applyRequestModelSettings({ request }) {
  const opts = getRequestOptions();
  if (opts.model && typeof opts.model === 'string') {
    request.model = opts.model;
  }
  if (typeof opts.temperature === 'number' && !Number.isNaN(opts.temperature)) {
    request.config = { ...(request.config || {}), temperature: opts.temperature };
  }
  return undefined;
}

/** Shared ADK beforeToolCallback to enforce user privacy toggles (rememberMemory / useNotes). */
export function enforcePrivacySettings({ tool }) {
  const opts = getRequestOptions();
  if (opts.rememberMemory === false && MEMORY_WRITE_TOOLS.has(tool.name)) {
    return {
      status: 'disabled',
      message: 'Remembering personal details is turned off in Settings -> Memory & privacy.',
    };
  }
  if (opts.useNotes === false && KNOWLEDGE_READ_TOOLS.has(tool.name)) {
    return {
      status: 'disabled',
      message: 'Using local Knowledge Notes is turned off in Settings -> Memory & privacy.',
    };
  }
  return undefined;
}

/** Create one specialist LlmAgent bound strictly to one tool group. */
export function createSpecialist({ name, description, instruction, tools }) {
  return new LlmAgent({
    name,
    model: MODEL_NAME,
    description,
    instruction: `${instruction} ${SAFETY_SUFFIX}`,
    tools,
    beforeModelCallback: applyRequestModelSettings,
    beforeToolCallback: enforcePrivacySettings,
  });
}
