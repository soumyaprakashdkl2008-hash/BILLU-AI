import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage();

const DEFAULTS = {
  model: '',
  temperature: undefined,
  responseLength: 'normal',
  rememberMemory: true,
  useNotes: true,
  displayName: '',
  language: '',
  planetId: '',
  behaviorTone: 'warm',
  explanationLevel: 'balanced',
};

/** Run an async handler with per-request BILLU AI runtime preferences & active planet context. */
export function runWithRequestOptions(opts, fn) {
  return storage.run({ ...DEFAULTS, ...(opts || {}) }, fn);
}

/** Read current per-request options inside instructions or ADK callbacks. */
export function getRequestOptions() {
  return storage.getStore() || DEFAULTS;
}
