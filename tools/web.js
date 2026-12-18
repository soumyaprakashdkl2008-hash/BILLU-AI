import crypto from 'node:crypto';
import { loadWebPage } from '@google/adk';
import { z } from 'zod';
import { createTool } from './_factory.js';
import { loadJsonData, saveJsonData } from './_store.js';

const GROUP = 'Web & Research';
const FILE = 'bookmarks.json';
const DEFAULT_DATA = { bookmarks: [], factChecks: [] };
const TIMEOUT_MS = 8000;
const MAX_CHARS = 8000;

/** Allow strictly public http/https URLs and block loopback/private/metadata targets. */
export function validatePublicHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL "${rawUrl}".`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new Error('Access denied: private or local network URLs are blocked.');
  }
  return parsed.toString();
}

export const webTools = [
  createTool(GROUP, {
    name: 'web_search',
    description: 'Use when searching the web for factual information or topic summaries.',
    parameters: z.object({ query: z.string().min(2).max(300) }),
    execute: async ({ query }) => {
      const apiUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) return { status: 'error', message: `Search request failed with HTTP ${res.status}.` };
      const data = await res.json();
      const related = (data.RelatedTopics || [])
        .flatMap((t) => (t.Topics ? t.Topics : [t]))
        .filter((t) => t.Text && t.FirstURL)
        .slice(0, 6)
        .map((t) => ({ title: t.Text.slice(0, 160), url: t.FirstURL }));
      return {
        status: 'success',
        result: {
          query,
          heading: data.Heading || '',
          abstract: data.AbstractText || '',
          abstractUrl: data.AbstractURL || '',
          related,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'fetch_page_text',
    description: 'Use when fetching readable text from a public http/https webpage with timeout and size caps.',
    parameters: z.object({ url: z.string().min(8) }),
    execute: async ({ url }) => {
      const safeUrl = validatePublicHttpUrl(url);
      const raw = await loadWebPage(safeUrl, { timeoutMs: TIMEOUT_MS });
      const text = raw.slice(0, MAX_CHARS);
      return { status: 'success', result: { url: safeUrl, truncated: raw.length > MAX_CHARS, text } };
    },
  }),

  createTool(GROUP, {
    name: 'extract_links',
    description: 'Use when extracting http/https links from a webpage URL or from provided HTML/Markdown text.',
    parameters: z.object({
      url: z.string().optional(),
      text: z.string().optional(),
    }),
    execute: async ({ url, text }) => {
      let body = text || '';
      if (!body && url) {
        const safeUrl = validatePublicHttpUrl(url);
        body = await loadWebPage(safeUrl, { timeoutMs: TIMEOUT_MS });
      }
      if (!body) return { status: 'error', message: 'Provide either url or text.' };
      const matches = body.match(/https?:\/\/[^\s<>"')]+/g) || [];
      return { status: 'success', result: [...new Set(matches)].slice(0, 50) };
    },
  }),

  createTool(GROUP, {
    name: 'summarize_url',
    description: 'Use when fetching a public webpage and preparing an extractive key-points digest for summarization.',
    parameters: z.object({ url: z.string().min(8), maxSentences: z.number().int().min(1).max(10).optional() }),
    execute: async ({ url, maxSentences = 5 }) => {
      const safeUrl = validatePublicHttpUrl(url);
      const raw = (await loadWebPage(safeUrl, { timeoutMs: TIMEOUT_MS })).slice(0, MAX_CHARS);
      const sentences = raw.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 30);
      return {
        status: 'success',
        result: { url: safeUrl, keyExcerpts: sentences.slice(0, maxSentences), rawLength: raw.length },
      };
    },
  }),

  createTool(GROUP, {
    name: 'check_url_status',
    description: 'Use when checking whether a public http/https URL is reachable and seeing its HTTP status code.',
    parameters: z.object({ url: z.string().min(8) }),
    execute: async ({ url }) => {
      const safeUrl = validatePublicHttpUrl(url);
      const res = await fetch(safeUrl, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
      return {
        status: 'success',
        result: { url: safeUrl, httpStatus: res.status, ok: res.ok, finalUrl: res.url },
      };
    },
  }),

  createTool(GROUP, {
    name: 'save_bookmark',
    description: 'Use when saving a useful webpage URL with title and optional tags to bookmarks.',
    parameters: z.object({
      url: z.string().min(8),
      title: z.string().min(1).max(200),
      tags: z.array(z.string().min(1).max(30)).optional(),
    }),
    execute: async ({ url, title, tags = [] }) => {
      const safeUrl = validatePublicHttpUrl(url);
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const entry = {
        id: crypto.randomUUID().slice(0, 8),
        url: safeUrl,
        title: title.trim(),
        tags: [...new Set(tags.map((t) => t.trim().toLowerCase()))],
        savedAt: new Date().toISOString(),
      };
      store.bookmarks.push(entry);
      await saveJsonData(FILE, store);
      return { status: 'success', result: entry };
    },
  }),

  createTool(GROUP, {
    name: 'list_bookmarks',
    description: 'Use when listing all saved web bookmarks.',
    parameters: z.object({ tag: z.string().optional() }),
    execute: ({ tag }) => {
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const out = tag
        ? store.bookmarks.filter((b) => b.tags.includes(tag.trim().toLowerCase()))
        : store.bookmarks;
      return { status: 'success', result: out };
    },
  }),

  createTool(GROUP, {
    name: 'search_bookmarks',
    description: 'Use when searching saved bookmarks by title, URL, or tag keyword.',
    parameters: z.object({ query: z.string().min(1).max(200) }),
    execute: ({ query }) => {
      const q = query.trim().toLowerCase();
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const matches = store.bookmarks.filter(
        (b) => b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q) || b.tags.some((t) => t.includes(q))
      );
      return { status: 'success', result: matches };
    },
  }),

  createTool(GROUP, {
    name: 'format_citation',
    description: 'Use when formatting an academic or web citation in APA, MLA, or IEEE style.',
    parameters: z.object({
      style: z.enum(['APA', 'MLA', 'IEEE']),
      author: z.string().min(1),
      title: z.string().min(1),
      year: z.string().min(4),
      url: z.string().optional(),
    }),
    execute: ({ style, author, title, year, url }) => {
      const safeUrl = url ? validatePublicHttpUrl(url) : '';
      let formatted = '';
      if (style === 'APA') formatted = `${author} (${year}). ${title}.${safeUrl ? ` ${safeUrl}` : ''}`;
      else if (style === 'MLA') formatted = `${author}. "${title}." ${year}.${safeUrl ? ` ${safeUrl}.` : ''}`;
      else formatted = `${author}, "${title}," ${year}.${safeUrl ? ` [Online]. Available: ${safeUrl}` : ''}`;
      return { status: 'success', result: formatted };
    },
  }),

  createTool(GROUP, {
    name: 'create_fact_check_note',
    description: 'Use when logging a claim verification / fact-check note with status and reference URLs.',
    parameters: z.object({
      claim: z.string().min(1).max(500),
      verdict: z.enum(['verified', 'unverified', 'disputed', 'false']),
      sources: z.array(z.string()).optional(),
      notes: z.string().max(1000).optional(),
    }),
    execute: async ({ claim, verdict, sources = [], notes = '' }) => {
      const validatedSources = sources.map((s) => validatePublicHttpUrl(s));
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const entry = {
        id: crypto.randomUUID().slice(0, 8),
        claim: claim.trim(),
        verdict,
        sources: validatedSources,
        notes: notes.trim(),
        checkedAt: new Date().toISOString(),
      };
      store.factChecks.push(entry);
      await saveJsonData(FILE, store);
      return { status: 'success', result: entry };
    },
  }),
];
