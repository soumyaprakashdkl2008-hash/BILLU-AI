// Pure voice interaction state machine (zero DOM dependencies so Node tests can verify every transition).

export const VOICE_STATES = {
  IDLE: 'idle',
  LISTENING: 'listening',
  THINKING: 'thinking',
  SPEAKING: 'speaking',
  ERROR: 'error',
};

export const VOICE_STATE_META = {
  idle: { icon: '🎙️', label: 'Ready', ariaText: 'Voice assistant is idle and ready.' },
  listening: { icon: '🔴', label: 'Listening...', ariaText: 'Microphone is active and listening.' },
  thinking: { icon: '🧠', label: 'Thinking...', ariaText: 'BILLU AI is thinking.' },
  speaking: { icon: '🔊', label: 'Speaking...', ariaText: 'BILLU AI is reading reply aloud.' },
  error: { icon: '⚠️', label: 'Voice issue', ariaText: 'Voice encountered an error.' },
};

// Explicit transition table guarantees UI buttons and status indicators never disagree.
export const VALID_TRANSITIONS = {
  idle: ['idle', 'listening', 'thinking', 'speaking', 'error'],
  listening: ['listening', 'thinking', 'speaking', 'idle', 'error'],
  thinking: ['thinking', 'speaking', 'idle', 'error'],
  speaking: ['speaking', 'listening', 'idle', 'error'],
  error: ['error', 'idle', 'listening', 'thinking', 'speaking'],
};

/** Create a single source-of-truth voice state machine. */
export function createVoiceStateMachine(initialState = VOICE_STATES.IDLE) {
  let state = VOICE_STATES[String(initialState).toUpperCase()] || VOICE_STATES.IDLE;
  let context = { detail: '', updatedAt: new Date().toISOString() };
  const listeners = new Set();

  function notify() {
    const meta = VOICE_STATE_META[state] || VOICE_STATE_META.idle;
    const snapshot = { state, ...meta, detail: context.detail, updatedAt: context.updatedAt };
    for (const fn of listeners) fn(snapshot);
  }

  function transition(nextState, detail = '') {
    const allowed = VALID_TRANSITIONS[state] || [];
    if (!allowed.includes(nextState)) {
      return { ok: false, state, reason: `Cannot transition from "${state}" to "${nextState}".` };
    }
    state = nextState;
    context = { detail: String(detail || ''), updatedAt: new Date().toISOString() };
    notify();
    return { ok: true, state, detail: context.detail };
  }

  function reset() {
    return transition(VOICE_STATES.IDLE, '');
  }

  function subscribe(fn) {
    listeners.add(fn);
    const meta = VOICE_STATE_META[state] || VOICE_STATE_META.idle;
    fn({ state, ...meta, detail: context.detail, updatedAt: context.updatedAt });
    return () => listeners.delete(fn);
  }

  return {
    getState: () => state,
    getSnapshot: () => ({ state, ...(VOICE_STATE_META[state] || VOICE_STATE_META.idle), ...context }),
    transition,
    reset,
    subscribe,
  };
}
