import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTraceStep, sanitizeTraceValue } from '../lib/trace.js';

test('sanitizeTraceValue redacts secrets, API keys, passwords, and truncates long payloads', () => {
  const secretObj = {
    query: 'machine learning',
    apiKey: 'AIzaSyD_1234567890ABCDEFGHIJKLMNOPQRST',
    password: 'super-secret-password',
    nested: { token: 'bearer-secret-token', safe: 'hello' },
  };
  const out = sanitizeTraceValue(secretObj, 180);
  assert.equal(out.includes('AIzaSyD'), false);
  assert.equal(out.includes('super-secret-password'), false);
  assert.equal(out.includes('bearer-secret-token'), false);
  assert.ok(out.includes('machine learning'));
  assert.ok(out.includes('[REDACTED]'));

  const longText = 'x'.repeat(500);
  assert.ok(sanitizeTraceValue(longText, 80).length <= 85);
});

test('formatTraceStep normalizes allowed step types safely', () => {
  const plan = formatTraceStep({ type: 'plan', author: 'billu_ai', tool: 'router', detail: 'Planning step' });
  assert.equal(plan.type, 'plan');
  assert.equal(plan.tool, 'router');
  assert.ok(plan.ts);

  const fallback = formatTraceStep({ type: 'weird', tool: 'calc', detail: { expression: '2+2' } });
  assert.equal(fallback.type, 'tool_call');
  assert.ok(fallback.detail.includes('2+2'));
});
