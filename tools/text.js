import { z } from 'zod';
import { createTool } from './_factory.js';

const GROUP = 'Text Utilities';

function countSyllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length <= 3) return w ? 1 : 0;
  const cleaned = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const matches = cleaned.match(/[aeiouy]{1,2}/g);
  return matches ? Math.max(1, matches.length) : 1;
}

export const textTools = [
  createTool(GROUP, {
    name: 'count_words_chars',
    description: 'Use when counting words, characters (with/without spaces), and lines in text.',
    parameters: z.object({ text: z.string() }),
    execute: ({ text }) => {
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      return {
        status: 'success',
        result: {
          words,
          characters: text.length,
          charactersNoSpaces: text.replace(/\s/g, '').length,
          lines: text === '' ? 0 : text.split(/\r?\n/).length,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'count_sentences',
    description: 'Use when counting sentences and paragraphs in a piece of text.',
    parameters: z.object({ text: z.string() }),
    execute: ({ text }) => {
      const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean).length;
      const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).length;
      return { status: 'success', result: { sentences, paragraphs } };
    },
  }),

  createTool(GROUP, {
    name: 'estimate_reading_time',
    description: 'Use when estimating how long it takes to read text at a given words-per-minute pace.',
    parameters: z.object({
      text: z.string(),
      wpm: z.number().int().min(50).max(1000).optional(),
    }),
    execute: ({ text, wpm = 200 }) => {
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      const minutes = Math.ceil(words / wpm);
      return { status: 'success', result: { words, wpm, minutes, seconds: Math.round((words / wpm) * 60) } };
    },
  }),

  createTool(GROUP, {
    name: 'convert_case',
    description: 'Use when converting text to UPPERCASE, lowercase, camelCase, snake_case, or kebab-case.',
    parameters: z.object({
      text: z.string(),
      style: z.enum(['upper', 'lower', 'camel', 'snake', 'kebab']),
    }),
    execute: ({ text, style }) => {
      if (style === 'upper') return { status: 'success', result: text.toUpperCase() };
      if (style === 'lower') return { status: 'success', result: text.toLowerCase() };
      const words = text.trim().toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      if (style === 'snake') return { status: 'success', result: words.join('_') };
      if (style === 'kebab') return { status: 'success', result: words.join('-') };
      const camel = words.map((w, i) => (i === 0 ? w : w[0].toUpperCase() + w.slice(1))).join('');
      return { status: 'success', result: camel };
    },
  }),

  createTool(GROUP, {
    name: 'slugify_text',
    description: 'Use when turning a title or sentence into a clean URL slug.',
    parameters: z.object({ text: z.string() }),
    execute: ({ text }) => ({
      status: 'success',
      result: text.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
    }),
  }),

  createTool(GROUP, {
    name: 'remove_duplicate_lines',
    description: 'Use when removing repeated lines from multi-line text.',
    parameters: z.object({ text: z.string(), caseSensitive: z.boolean().optional() }),
    execute: ({ text, caseSensitive = true }) => {
      const seen = new Set();
      const out = [];
      for (const line of text.split(/\r?\n/)) {
        const key = caseSensitive ? line : line.toLowerCase();
        if (!seen.has(key)) { seen.add(key); out.push(line); }
      }
      return { status: 'success', result: out.join('\n') };
    },
  }),

  createTool(GROUP, {
    name: 'sort_lines',
    description: 'Use when sorting lines alphabetically ascending or descending.',
    parameters: z.object({ text: z.string(), order: z.enum(['asc', 'desc']).optional() }),
    execute: ({ text, order = 'asc' }) => {
      const lines = text.split(/\r?\n/).sort((a, b) => a.localeCompare(b));
      if (order === 'desc') lines.reverse();
      return { status: 'success', result: lines.join('\n') };
    },
  }),

  createTool(GROUP, {
    name: 'find_replace_text',
    description: 'Use when replacing all occurrences of a word or substring in text.',
    parameters: z.object({
      text: z.string(),
      find: z.string().min(1),
      replace: z.string(),
      caseSensitive: z.boolean().optional(),
    }),
    execute: ({ text, find, replace, caseSensitive = true }) => {
      const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(escaped, caseSensitive ? 'g' : 'gi');
      return { status: 'success', result: text.replace(re, replace) };
    },
  }),

  createTool(GROUP, {
    name: 'extract_emails',
    description: 'Use when extracting all email addresses found inside text.',
    parameters: z.object({ text: z.string() }),
    execute: ({ text }) => {
      const matches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
      return { status: 'success', result: [...new Set(matches)] };
    },
  }),

  createTool(GROUP, {
    name: 'extract_urls',
    description: 'Use when extracting all http/https URLs from text.',
    parameters: z.object({ text: z.string() }),
    execute: ({ text }) => {
      const matches = text.match(/https?:\/\/[^\s<>"')]+/g) || [];
      return { status: 'success', result: [...new Set(matches)] };
    },
  }),

  createTool(GROUP, {
    name: 'extract_numbers',
    description: 'Use when extracting all numeric values from text.',
    parameters: z.object({ text: z.string() }),
    execute: ({ text }) => {
      const matches = (text.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      return { status: 'success', result: matches };
    },
  }),

  createTool(GROUP, {
    name: 'remove_extra_spaces',
    description: 'Use when cleaning up multiple spaces, tabs, or blank lines in text.',
    parameters: z.object({ text: z.string() }),
    execute: ({ text }) => ({
      status: 'success',
      result: text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(),
    }),
  }),

  createTool(GROUP, {
    name: 'reverse_text',
    description: 'Use when reversing text character by character or word by word.',
    parameters: z.object({ text: z.string(), byWords: z.boolean().optional() }),
    execute: ({ text, byWords = false }) => ({
      status: 'success',
      result: byWords ? text.trim().split(/\s+/).reverse().join(' ') : [...text].reverse().join(''),
    }),
  }),

  createTool(GROUP, {
    name: 'check_palindrome',
    description: 'Use when checking whether a word or phrase reads the same forward and backward.',
    parameters: z.object({ text: z.string() }),
    execute: ({ text }) => {
      const clean = text.toLowerCase().replace(/[^a-z0-9]/g, '');
      const isPalindrome = clean.length > 0 && clean === [...clean].reverse().join('');
      return { status: 'success', result: { clean, isPalindrome } };
    },
  }),

  createTool(GROUP, {
    name: 'readability_score',
    description: 'Use when computing Flesch Reading Ease and grade level readability for English text.',
    parameters: z.object({ text: z.string().min(1) }),
    execute: ({ text }) => {
      const words = text.trim().split(/\s+/).filter(Boolean);
      const sentences = Math.max(1, text.split(/[.!?]+/).filter((s) => s.trim()).length);
      const syllables = words.reduce((sum, w) => sum + countSyllables(w), 0);
      const wCount = Math.max(1, words.length);
      const ease = 206.835 - 1.015 * (wCount / sentences) - 84.6 * (syllables / wCount);
      return {
        status: 'success',
        result: { words: wCount, sentences, syllables, fleschReadingEase: Math.round(ease * 10) / 10 },
      };
    },
  }),

  createTool(GROUP, {
    name: 'keyword_frequency',
    description: 'Use when finding the most frequent words in text.',
    parameters: z.object({ text: z.string(), topN: z.number().int().min(1).max(50).optional() }),
    execute: ({ text, topN = 10 }) => {
      const counts = new Map();
      for (const w of text.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length >= 2)) {
        counts.set(w, (counts.get(w) || 0) + 1);
      }
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, topN).map(([word, count]) => ({ word, count }));
      return { status: 'success', result: top };
    },
  }),

  createTool(GROUP, {
    name: 'truncate_text',
    description: 'Use when shortening text to a maximum character length with an ellipsis.',
    parameters: z.object({ text: z.string(), maxLength: z.number().int().min(4).max(10000) }),
    execute: ({ text, maxLength }) => ({
      status: 'success',
      result: text.length <= maxLength ? text : `${text.slice(0, maxLength - 3)}...`,
    }),
  }),

  createTool(GROUP, {
    name: 'text_diff',
    description: 'Use when comparing two multi-line texts to see added and removed lines.',
    parameters: z.object({ textA: z.string(), textB: z.string() }),
    execute: ({ textA, textB }) => {
      const aLines = textA.split(/\r?\n/);
      const bLines = textB.split(/\r?\n/);
      const setA = new Set(aLines);
      const setB = new Set(bLines);
      return {
        status: 'success',
        result: {
          removed: aLines.filter((l) => !setB.has(l)),
          added: bLines.filter((l) => !setA.has(l)),
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'title_case',
    description: 'Use when formatting a heading or sentence in Title Case.',
    parameters: z.object({ text: z.string() }),
    execute: ({ text }) => {
      const small = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'for', 'nor', 'on', 'at', 'to', 'by', 'in', 'of']);
      const words = text.trim().toLowerCase().split(/\s+/);
      const out = words.map((w, i) =>
        i > 0 && i < words.length - 1 && small.has(w) ? w : w ? w[0].toUpperCase() + w.slice(1) : w
      );
      return { status: 'success', result: out.join(' ') };
    },
  }),

  createTool(GROUP, {
    name: 'format_bullet_list',
    description: 'Use when converting lines or comma-separated items into a Markdown bullet or numbered list.',
    parameters: z.object({
      items: z.string(),
      numbered: z.boolean().optional(),
    }),
    execute: ({ items, numbered = false }) => {
      const lines = items.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
      const formatted = lines.map((l, i) => (numbered ? `${i + 1}. ${l}` : `- ${l}`)).join('\n');
      return { status: 'success', result: formatted };
    },
  }),
];
