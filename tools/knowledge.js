import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { createTool, requireConfirm } from './_factory.js';
import { DEFAULT_KNOWLEDGE_DIR, listKnowledgeFiles, searchKnowledge } from '../knowledge.js';

const GROUP = 'Knowledge Base';

function safeKnowledgeDocPath(filename) {
  const base = path.basename(String(filename || '').trim());
  if (!base || base === '.' || base === '..') throw new Error('Invalid document filename.');
  const ext = path.extname(base).toLowerCase();
  if (ext !== '.md' && ext !== '.txt') {
    throw new Error('Only .md and .txt files are allowed in knowledge/.');
  }
  return { base, fullPath: path.join(DEFAULT_KNOWLEDGE_DIR, base) };
}

export const knowledgeTools = [
  createTool(GROUP, {
    name: 'search_knowledge_base',
    description: 'Use when searching the user’s .txt and .md notes in knowledge/ for relevant passages.',
    parameters: z.object({
      query: z.string().min(1).max(300),
      maxResults: z.number().int().min(1).max(10).optional(),
    }),
    execute: ({ query, maxResults = 3 }) => {
      const res = searchKnowledge(query, { maxResults });
      return { status: 'success', result: res };
    },
  }),

  createTool(GROUP, {
    name: 'list_knowledge_documents',
    description: 'Use when listing all .txt and .md documents stored in the knowledge/ folder.',
    parameters: z.object({}),
    execute: () => {
      const files = listKnowledgeFiles(DEFAULT_KNOWLEDGE_DIR).map((f) =>
        path.relative(DEFAULT_KNOWLEDGE_DIR, f).replace(/\\/g, '/')
      );
      return { status: 'success', result: files };
    },
  }),

  createTool(GROUP, {
    name: 'add_knowledge_document',
    description: 'Use when saving a new .md or .txt note into knowledge/ (overwriting existing requires confirm: true).',
    parameters: z.object({
      filename: z.string().min(3).max(120),
      content: z.string().min(1).max(200000),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ filename, content, confirm }) => {
      const { base, fullPath } = safeKnowledgeDocPath(filename);
      if (fs.existsSync(fullPath)) {
        const guard = requireConfirm(confirm, `overwriting knowledge document "${base}"`);
        if (guard) return guard;
      }
      await fs.promises.mkdir(DEFAULT_KNOWLEDGE_DIR, { recursive: true });
      await fs.promises.writeFile(fullPath, content, 'utf8');
      return { status: 'success', result: { filename: base, bytes: Buffer.byteLength(content, 'utf8') } };
    },
  }),

  createTool(GROUP, {
    name: 'remove_knowledge_document',
    description: 'Use when deleting a document from knowledge/ after explicit user confirmation (confirm: true).',
    parameters: z.object({
      filename: z.string().min(3).max(120),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ filename, confirm }) => {
      const { base, fullPath } = safeKnowledgeDocPath(filename);
      const guard = requireConfirm(confirm, `deleting knowledge document "${base}"`);
      if (guard) return guard;
      if (!fs.existsSync(fullPath)) return { status: 'error', message: `Document "${base}" not found in knowledge/.` };
      await fs.promises.unlink(fullPath);
      return { status: 'success', result: { deleted: base } };
    },
  }),

  createTool(GROUP, {
    name: 'get_knowledge_document_summary',
    description: 'Use when reading metadata and the opening summary of a specific document inside knowledge/.',
    parameters: z.object({
      filename: z.string().min(3).max(120),
      maxSentences: z.number().int().min(1).max(10).optional(),
    }),
    execute: ({ filename, maxSentences = 5 }) => {
      const { base, fullPath } = safeKnowledgeDocPath(filename);
      if (!fs.existsSync(fullPath)) return { status: 'error', message: `Document "${base}" not found in knowledge/.` };
      const text = fs.readFileSync(fullPath, 'utf8');
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
      return {
        status: 'success',
        result: {
          filename: base,
          words,
          characters: text.length,
          summary: sentences.slice(0, maxSentences).join(' '),
        },
      };
    },
  }),
];
