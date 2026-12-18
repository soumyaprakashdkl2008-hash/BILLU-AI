import crypto from 'node:crypto';
import { z } from 'zod';
import { createTool } from './_factory.js';

const GROUP = 'Developer Utilities';

const HTTP_STATUS_MAP = {
  200: 'OK — Request succeeded.',
  201: 'Created — New resource created.',
  204: 'No Content — Succeeded with empty response body.',
  301: 'Moved Permanently — Resource permanently redirected.',
  302: 'Found — Temporary redirect.',
  304: 'Not Modified — Cached version is still valid.',
  400: 'Bad Request — Invalid syntax, missing parameter, or malformed payload.',
  401: 'Unauthorized — Authentication credentials missing or invalid.',
  403: 'Forbidden — Authenticated, but lacks permission.',
  404: 'Not Found — Resource or route does not exist.',
  409: 'Conflict — Request conflicts with current resource state.',
  422: 'Unprocessable Entity — Semantic validation failed.',
  429: 'Too Many Requests — Rate limit exceeded.',
  500: 'Internal Server Error — Unhandled error on the server.',
  502: 'Bad Gateway — Invalid upstream response.',
  503: 'Service Unavailable — Server overloaded or down for maintenance.',
  504: 'Gateway Timeout — Upstream server timed out.',
};

function parseSemver(v) {
  const m = String(v).trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) throw new Error(`Invalid semver "${v}". Expected MAJOR.MINOR.PATCH`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export const devTools = [
  createTool(GROUP, {
    name: 'prettify_json',
    description: 'Use when formatting or minifying JSON with customizable indentation.',
    parameters: z.object({ jsonText: z.string().min(1), indent: z.number().int().min(0).max(8).optional() }),
    execute: ({ jsonText, indent = 2 }) => ({
      status: 'success',
      result: JSON.stringify(JSON.parse(jsonText), null, indent),
    }),
  }),

  createTool(GROUP, {
    name: 'test_regex',
    description: 'Use when testing a regular expression pattern and flags against sample text.',
    parameters: z.object({
      pattern: z.string().min(1).max(300),
      flags: z.string().max(10).optional(),
      text: z.string(),
    }),
    execute: ({ pattern, flags = 'g', text }) => {
      const safeFlags = [...new Set(flags.replace(/[^gimsuy]/g, ''))].join('');
      const re = new RegExp(pattern, safeFlags);
      const matches = [];
      if (safeFlags.includes('g')) {
        for (const m of text.matchAll(re)) {
          matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
          if (matches.length >= 100) break;
        }
      } else {
        const m = text.match(re);
        if (m) matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
      }
      return { status: 'success', result: { matched: matches.length > 0, count: matches.length, matches } };
    },
  }),

  createTool(GROUP, {
    name: 'base64_convert',
    description: 'Use when encoding plain text to Base64 or decoding Base64 back to UTF-8 text.',
    parameters: z.object({ mode: z.enum(['encode', 'decode']), text: z.string() }),
    execute: ({ mode, text }) => ({
      status: 'success',
      result:
        mode === 'encode'
          ? Buffer.from(text, 'utf8').toString('base64')
          : Buffer.from(text, 'base64').toString('utf8'),
    }),
  }),

  createTool(GROUP, {
    name: 'url_convert',
    description: 'Use when URL-encoding or URL-decoding strings or query components.',
    parameters: z.object({ mode: z.enum(['encode', 'decode']), text: z.string() }),
    execute: ({ mode, text }) => ({
      status: 'success',
      result: mode === 'encode' ? encodeURIComponent(text) : decodeURIComponent(text),
    }),
  }),

  createTool(GROUP, {
    name: 'hash_sha256',
    description: 'Use when generating a SHA-256 (or SHA-512) cryptographic hex digest of text.',
    parameters: z.object({
      text: z.string(),
      algorithm: z.enum(['sha256', 'sha512']).optional(),
    }),
    execute: ({ text, algorithm = 'sha256' }) => ({
      status: 'success',
      result: crypto.createHash(algorithm).update(text, 'utf8').digest('hex'),
    }),
  }),

  createTool(GROUP, {
    name: 'generate_uuid',
    description: 'Use when generating one or more random RFC 4122 v4 UUIDs.',
    parameters: z.object({ count: z.number().int().min(1).max(20).optional() }),
    execute: ({ count = 1 }) => ({
      status: 'success',
      result: Array.from({ length: count }, () => crypto.randomUUID()),
    }),
  }),

  createTool(GROUP, {
    name: 'convert_timestamp',
    description: 'Use when converting between Unix timestamps (seconds or ms) and ISO 8601 dates.',
    parameters: z.object({
      value: z.union([z.number(), z.string()]),
    }),
    execute: ({ value }) => {
      if (typeof value === 'number' || /^\d+$/.test(String(value).trim())) {
        const n = Number(value);
        const ms = n < 1e12 ? n * 1000 : n;
        const dt = new Date(ms);
        return {
          status: 'success',
          result: { seconds: Math.floor(ms / 1000), milliseconds: ms, iso: dt.toISOString(), utc: dt.toUTCString() },
        };
      }
      const ms = Date.parse(String(value));
      if (Number.isNaN(ms)) return { status: 'error', message: `Invalid date or timestamp "${value}".` };
      return { status: 'success', result: { seconds: Math.floor(ms / 1000), milliseconds: ms, iso: new Date(ms).toISOString() } };
    },
  }),

  createTool(GROUP, {
    name: 'convert_color',
    description: 'Use when converting colors between HEX (#RRGGBB) and RGB (r, g, b) values.',
    parameters: z.object({
      hex: z.string().optional(),
      r: z.number().int().min(0).max(255).optional(),
      g: z.number().int().min(0).max(255).optional(),
      b: z.number().int().min(0).max(255).optional(),
    }),
    execute: ({ hex, r, g, b }) => {
      if (hex) {
        const clean = hex.trim().replace(/^#/, '');
        const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
        if (!/^[0-9a-fA-F]{6}$/.test(full)) return { status: 'error', message: `Invalid hex color "${hex}".` };
        return {
          status: 'success',
          result: {
            hex: `#${full.toUpperCase()}`,
            r: parseInt(full.slice(0, 2), 16),
            g: parseInt(full.slice(2, 4), 16),
            b: parseInt(full.slice(4, 6), 16),
          },
        };
      }
      if ([r, g, b].some((v) => v === undefined)) {
        return { status: 'error', message: 'Provide either hex or all of r, g, b.' };
      }
      const toHex = (n) => n.toString(16).padStart(2, '0').toUpperCase();
      return { status: 'success', result: { hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`, r, g, b } };
    },
  }),

  createTool(GROUP, {
    name: 'explain_cron',
    description: 'Use when translating a 5-field cron expression (e.g. "0 9 * * 1-5") into plain English.',
    parameters: z.object({ expression: z.string().min(5).max(100) }),
    execute: ({ expression }) => {
      const parts = expression.trim().split(/\s+/);
      if (parts.length !== 5) return { status: 'error', message: 'Cron expression must have 5 fields: min hour dom month dow.' };
      const [min, hr, dom, mon, dow] = parts;
      const desc = `Runs at minute "${min}", hour "${hr}", day-of-month "${dom}", month "${mon}", day-of-week "${dow}".`;
      return { status: 'success', result: { expression, fields: { minute: min, hour: hr, dayOfMonth: dom, month: mon, dayOfWeek: dow }, explanation: desc } };
    },
  }),

  createTool(GROUP, {
    name: 'markdown_to_plain_text',
    description: 'Use when stripping Markdown formatting (headings, links, bold/italic, code fences) into plain text.',
    parameters: z.object({ markdown: z.string() }),
    execute: ({ markdown }) => {
      const plain = markdown
        .replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-zA-Z0-9_-]*\n?|```/g, ''))
        .replace(/`([^`]+)`/g, '$1')
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/(\*\*|__|\*|_|~~)/g, '')
        .replace(/^>\s?/gm, '')
        .trim();
      return { status: 'success', result: plain };
    },
  }),

  createTool(GROUP, {
    name: 'diff_texts',
    description: 'Use when comparing two code snippets or strings line by line to see differences.',
    parameters: z.object({ left: z.string(), right: z.string() }),
    execute: ({ left, right }) => {
      const a = left.split(/\r?\n/);
      const b = right.split(/\r?\n/);
      const maxLen = Math.max(a.length, b.length);
      const changes = [];
      for (let i = 0; i < maxLen; i++) {
        if (a[i] !== b[i]) changes.push({ line: i + 1, left: a[i] ?? null, right: b[i] ?? null });
      }
      return { status: 'success', result: { identical: changes.length === 0, changeCount: changes.length, changes } };
    },
  }),

  createTool(GROUP, {
    name: 'generate_password',
    description: 'Use when generating a strong random password with configurable length and symbol inclusion.',
    parameters: z.object({
      length: z.number().int().min(8).max(128).optional(),
      includeSymbols: z.boolean().optional(),
    }),
    execute: ({ length = 16, includeSymbols = true }) => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789' + (includeSymbols ? '!@#$%^&*_-+=' : '');
      let out = '';
      for (let i = 0; i < length; i++) out += chars[crypto.randomInt(0, chars.length)];
      return { status: 'success', result: out };
    },
  }),

  createTool(GROUP, {
    name: 'generate_lorem_ipsum',
    description: 'Use when generating placeholder Lorem Ipsum sentences or paragraphs for UI/mockups.',
    parameters: z.object({ paragraphs: z.number().int().min(1).max(10).optional() }),
    execute: ({ paragraphs = 1 }) => {
      const base = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris.';
      return { status: 'success', result: Array.from({ length: paragraphs }, () => base).join('\n\n') };
    },
  }),

  createTool(GROUP, {
    name: 'compare_semver',
    description: 'Use when comparing two semantic version strings like 1.10.0 and 1.2.3.',
    parameters: z.object({ versionA: z.string().min(5), versionB: z.string().min(5) }),
    execute: ({ versionA, versionB }) => {
      const a = parseSemver(versionA);
      const b = parseSemver(versionB);
      let cmp = 0;
      for (let i = 0; i < 3; i++) {
        if (a[i] !== b[i]) { cmp = a[i] > b[i] ? 1 : -1; break; }
      }
      return {
        status: 'success',
        result: { comparison: cmp, relation: cmp === 0 ? 'equal' : cmp > 0 ? 'greater' : 'less' },
      };
    },
  }),

  createTool(GROUP, {
    name: 'explain_http_status',
    description: 'Use when looking up what an HTTP status code like 201, 404, 429, or 503 means.',
    parameters: z.object({ code: z.number().int().min(100).max(599) }),
    execute: ({ code }) => ({
      status: 'success',
      result: {
        code,
        category: `${Math.floor(code / 100)}xx`,
        meaning: HTTP_STATUS_MAP[code] || `HTTP status ${code} (standard ${Math.floor(code / 100)}xx class response).`,
      },
    }),
  }),
];
