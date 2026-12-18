import { FunctionTool } from '@google/adk';
import { logEvent } from '../logger.js';
import { loadJsonData, saveJsonData } from './_store.js';

const STATS_FILE = 'tool_stats.json';
const usageCounts = loadJsonData(STATS_FILE, {});
let statsDirty = false;
let flushTimer = null;

function recordToolUsage(name) {
  usageCounts[name] = (usageCounts[name] || 0) + 1;
  statsDirty = true;
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (statsDirty) {
        statsDirty = false;
        void saveJsonData(STATS_FILE, usageCounts);
      }
    }, 500);
    flushTimer.unref?.();
  }
}

/** Read current tool usage counts. */
export function getToolUsageSnapshot() {
  return { ...usageCounts };
}

/**
 * Create an ADK FunctionTool with consistent group metadata, safe error catching,
 * and automatic tool usage tracking.
 */
export function createTool(group, { name, description, parameters, execute }) {
  const tool = new FunctionTool({
    name,
    description,
    parameters,
    execute: async (input, toolContext) => {
      recordToolUsage(name);
      const started = Date.now();
      try {
        const res = await execute(input, toolContext);
        const st = res?.status || 'ok';
        logEvent({
          level: st === 'error' ? 'warn' : 'info',
          category: 'tool',
          userId: toolContext?.userId || 'system',
          toolName: name,
          action: `${group}: ${name}`,
          durationMs: Date.now() - started,
          status: st,
          detail: st === 'error' ? res?.message || '' : '',
        });
        return res;
      } catch (err) {
        logEvent({
          level: 'error',
          category: 'tool',
          userId: toolContext?.userId || 'system',
          toolName: name,
          action: `${group}: ${name}`,
          durationMs: Date.now() - started,
          status: 'error',
          detail: err?.message || 'Tool execution failed.',
        });
        return {
          status: 'error',
          message: err?.message || 'Tool execution failed.',
        };
      }
    },
  });
  tool.group = group;
  return tool;
}

/** Helper to enforce explicit confirmation on destructive operations. */
export function requireConfirm(confirm, actionLabel) {
  if (confirm === true) return null;
  return {
    status: 'confirmation_required',
    message: `Please ask the user to confirm before ${actionLabel}, then call this tool again with confirm: true.`,
  };
}
