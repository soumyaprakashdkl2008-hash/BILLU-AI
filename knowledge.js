import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_KNOWLEDGE_DIR = path.join(__dirname, 'knowledge');

// Common filler words ignored so keyword search focuses on meaningful terms.
const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'how',
  'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'that', 'the',
  'this', 'to', 'what', 'when', 'where', 'which', 'who', 'why', 'with',
]);

/** Collect all .txt and .md files inside a folder (recursively). */
export function listKnowledgeFiles(knowledgeDir = DEFAULT_KNOWLEDGE_DIR) {
  if (!fs.existsSync(knowledgeDir)) return [];

  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && /\.(txt|md)$/i.test(entry.name)) {
        files.push(fullPath);
      }
    }
  };
  walk(knowledgeDir);
  return files;
}

/** Split a file's text into clean, searchable chunks (paragraphs capped at ~700 chars). */
export function chunkText(text, maxChunkLength = 700) {
  const paragraphs = String(text)
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks = [];
  let current = '';

  for (const para of paragraphs) {
    if (current && current.length + para.length + 2 > maxChunkLength) {
      chunks.push(current);
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Extract meaningful lowercase keywords from a query string. */
export function extractKeywords(query) {
  const tokens = String(query)
    .toLowerCase()
    .split(/[^a-z0-9_+#]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}

/** Search .txt and .md notes in knowledgeDir and return the top matching passages. */
export function searchKnowledge(query, options = {}) {
  const knowledgeDir = options.knowledgeDir || DEFAULT_KNOWLEDGE_DIR;
  const maxResults = options.maxResults ?? 4;
  const cleanQuery = String(query || '').trim();

  if (!cleanQuery) {
    return { found: false, matches: [], message: 'Please provide a search query.' };
  }

  const files = listKnowledgeFiles(knowledgeDir);
  if (!files.length) {
    return {
      found: false,
      matches: [],
      message: 'No .txt or .md files found in the knowledge folder yet.',
    };
  }

  const keywords = extractKeywords(cleanQuery);
  const lowerQuery = cleanQuery.toLowerCase();
  const scored = [];

  for (const filePath of files) {
    const relPath = path.relative(knowledgeDir, filePath).replace(/\\/g, '/');
    const fileLower = relPath.toLowerCase();
    let content = '';
    try {
      content = fs.readFileSync(filePath, 'utf-8');
    } catch {
      continue;
    }

    for (const chunk of chunkText(content)) {
      const chunkLower = chunk.toLowerCase();
      let score = 0;

      // Exact phrase match gets a strong boost.
      if (lowerQuery.length >= 3 && chunkLower.includes(lowerQuery)) {
        score += 5;
      }

      // Score each keyword appearing in the chunk or filename.
      for (const kw of keywords) {
        if (chunkLower.includes(kw)) score += 2;
        if (fileLower.includes(kw)) score += 1;
      }

      if (score > 0) {
        scored.push({
          file: relPath,
          score,
          excerpt: chunk.slice(0, 750),
        });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const matches = scored.slice(0, maxResults);

  if (!matches.length) {
    return {
      found: false,
      matches: [],
      message: `Nothing relevant found in the knowledge folder for "${cleanQuery}".`,
    };
  }

  return {
    found: true,
    matches,
    message: `Found ${matches.length} relevant passage(s) in your notes.`,
  };
}
