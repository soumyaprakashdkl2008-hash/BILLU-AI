// Pure helper to format and redact ADK agent plan, routing, tool-call, and observation trace steps.
import { sanitizeLogDetail } from '../logger.js';

const SENSITIVE_KEY_RE = /key|token|secret|password|auth|cookie/i;

function redactObject(value, depth = 0) {
  if (depth > 3 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.slice(0, 8).map((v) => redactObject(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 12)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : redactObject(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Produce a compact, secret-safe summary string for a tool argument or observation payload. */
export function sanitizeTraceValue(val, maxLen = 240) {
  let raw = '';
  if (typeof val === 'string') {
    raw = val;
  } else if (val === null || val === undefined) {
    raw = '';
  } else {
    try {
      raw = JSON.stringify(redactObject(val));
    } catch {
      raw = String(val);
    }
  }
  const clean = sanitizeLogDetail(raw);
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}...` : clean;
}

/** Build a normalized trace event object streamed to the UI over SSE. */
export function formatTraceStep({ type = 'tool_call', author = 'billu_ai', tool = '', detail = '', ts } = {}) {
  const allowedTypes = new Set(['plan', 'route', 'tool_call', 'tool_result']);
  return {
    type: allowedTypes.has(type) ? type : 'tool_call',
    author: String(author || 'billu_ai').slice(0, 60),
    tool: String(tool || '').slice(0, 80),
    detail: sanitizeTraceValue(detail, 240),
    ts: ts || new Date().toISOString(),
  };
}
