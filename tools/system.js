import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { createTool, getToolUsageSnapshot } from './_factory.js';
import { DATA_DIR, PROJECT_ROOT } from './_store.js';
import { DEFAULT_KNOWLEDGE_DIR, listKnowledgeFiles } from '../knowledge.js';

const GROUP = 'System Info';

async function loadRegistryLazy() {
  return import('./index.js');
}

export const systemTools = [
  createTool(GROUP, {
    name: 'get_app_version',
    description: 'Use when checking the BILLU AI app name, version, Node.js runtime version, and configured model name (never reads secrets).',
    parameters: z.object({}),
    execute: () => {
      const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
      return {
        status: 'success',
        result: {
          name: pkg.name,
          version: pkg.version,
          nodeVersion: process.version,
          modelName: process.env.MODEL_NAME || 'gemini-3.5-flash-lite',
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'list_available_tools',
    description: 'Use when listing all registered tool names and total tool count (optionally filtered by search text).',
    parameters: z.object({ query: z.string().optional() }),
    execute: async ({ query }) => {
      const { toolRegistry } = await loadRegistryLazy();
      const q = (query || '').trim().toLowerCase();
      const filtered = q
        ? toolRegistry.filter((t) => t.name.includes(q) || t.group.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
        : toolRegistry;
      return { status: 'success', result: { totalCount: toolRegistry.length, shown: filtered.length, tools: filtered } };
    },
  }),

  createTool(GROUP, {
    name: 'list_tools_by_group',
    description: 'Use when viewing all 17 tool groups and the exact count and tool names in each group.',
    parameters: z.object({ group: z.string().optional() }),
    execute: async ({ group }) => {
      const { toolGroups } = await loadRegistryLazy();
      if (group) {
        const key = Object.keys(toolGroups).find((g) => g.toLowerCase().includes(group.trim().toLowerCase()));
        if (!key) return { status: 'error', message: `No tool group matching "${group}".` };
        return {
          status: 'success',
          result: { group: key, count: toolGroups[key].length, tools: toolGroups[key].map((t) => t.name) },
        };
      }
      const summary = Object.entries(toolGroups).map(([name, list]) => ({
        group: name,
        count: list.length,
        tools: list.map((t) => t.name),
      }));
      return { status: 'success', result: { groupCount: summary.length, totalTools: summary.reduce((s, g) => s + g.count, 0), groups: summary } };
    },
  }),

  createTool(GROUP, {
    name: 'get_tool_usage_stats',
    description: 'Use when checking how many times each tool has been called.',
    parameters: z.object({ topN: z.number().int().min(1).max(200).optional() }),
    execute: ({ topN = 20 }) => {
      const snapshot = getToolUsageSnapshot();
      const sorted = Object.entries(snapshot)
        .sort((a, b) => b[1] - a[1])
        .slice(0, topN)
        .map(([tool, calls]) => ({ tool, calls }));
      return { status: 'success', result: { totalTrackedCalls: Object.values(snapshot).reduce((s, n) => s + n, 0), topTools: sorted } };
    },
  }),

  createTool(GROUP, {
    name: 'system_health_check',
    description: 'Use when checking read-only system status: uptime, memory usage, knowledge docs, data files, and tool registry count.',
    parameters: z.object({}),
    execute: async () => {
      const { allTools } = await loadRegistryLazy();
      const docs = listKnowledgeFiles(DEFAULT_KNOWLEDGE_DIR).length;
      const dataFiles = fs.existsSync(DATA_DIR) ? fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json')).length : 0;
      return {
        status: 'success',
        result: {
          status: 'ok',
          uptimeSeconds: Math.round(process.uptime()),
          memoryRssMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
          registeredTools: allTools.length,
          knowledgeDocuments: docs,
          dataFiles,
        },
      };
    },
  }),
];
