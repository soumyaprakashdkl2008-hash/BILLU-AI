import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { buildZipBuffer } from '../lib/zip.js';
import { createTool, requireConfirm } from './_factory.js';
import { WORKSPACE_DIR } from './_store.js';

const GROUP = 'Files (Workspace)';

/** Ensure workspace/ exists and resolve a relative path strictly inside it. */
export function resolveWorkspacePath(relPath = '.', { allowRoot = false } = {}) {
  fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
  const raw = String(relPath ?? '').trim();
  if (!raw || raw === '.') {
    if (!allowRoot) throw new Error('A relative file path inside workspace/ is required.');
    return WORKSPACE_DIR;
  }
  if (raw.includes('\0')) throw new Error('Invalid null byte in path.');
  if (path.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw) || raw.startsWith('\\')) {
    throw new Error('Access denied: only relative paths inside workspace/ are allowed.');
  }
  const baseName = path.basename(raw).toLowerCase();
  if (baseName === '.env' || baseName.startsWith('.env.')) {
    throw new Error('Access denied: .env files cannot be accessed.');
  }

  const rootReal = fs.realpathSync(WORKSPACE_DIR);
  const resolved = path.resolve(rootReal, raw);
  if (resolved !== rootReal && !resolved.startsWith(rootReal + path.sep)) {
    throw new Error('Access denied: path escapes the workspace/ sandbox.');
  }

  // Verify existing ancestors via realpath to block symlink escapes.
  let probe = resolved;
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  if (fs.existsSync(probe)) {
    const realProbe = fs.realpathSync(probe);
    if (realProbe !== rootReal && !realProbe.startsWith(rootReal + path.sep)) {
      throw new Error('Access denied: symlink escapes workspace/.');
    }
  }
  return resolved;
}

function toRelWorkspace(absPath) {
  return path.relative(fs.realpathSync(WORKSPACE_DIR), absPath).replace(/\\/g, '/') || '.';
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell); rows.push(row); row = []; cell = ''; i++;
    } else if (ch === '\n') {
      row.push(cell); rows.push(row); row = []; cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

export const fileTools = [
  createTool(GROUP, {
    name: 'list_workspace_files',
    description: 'Use when listing files and subfolders inside workspace/ (or a relative subfolder inside workspace/).',
    parameters: z.object({ folder: z.string().optional() }),
    execute: ({ folder = '.' }) => {
      const target = resolveWorkspacePath(folder, { allowRoot: true });
      if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
        return { status: 'error', message: `Folder "${folder}" not found inside workspace/.` };
      }
      const items = fs.readdirSync(target, { withFileTypes: true }).map((d) => ({
        name: d.name,
        path: toRelWorkspace(path.join(target, d.name)),
        type: d.isDirectory() ? 'folder' : 'file',
      }));
      return { status: 'success', result: items };
    },
  }),

  createTool(GROUP, {
    name: 'read_workspace_file',
    description: 'Use when reading the text contents of a file inside workspace/.',
    parameters: z.object({
      filePath: z.string().min(1),
      maxChars: z.number().int().min(100).max(50000).optional(),
    }),
    execute: ({ filePath, maxChars = 20000 }) => {
      const abs = resolveWorkspacePath(filePath);
      if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        return { status: 'error', message: `File "${filePath}" not found in workspace/.` };
      }
      const text = fs.readFileSync(abs, 'utf8');
      return {
        status: 'success',
        result: { path: toRelWorkspace(abs), truncated: text.length > maxChars, content: text.slice(0, maxChars) },
      };
    },
  }),

  createTool(GROUP, {
    name: 'write_workspace_file',
    description: 'Use when creating or overwriting a file inside workspace/ (overwriting requires confirm: true).',
    parameters: z.object({
      filePath: z.string().min(1),
      content: z.string().max(200000),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ filePath, content, confirm }) => {
      const abs = resolveWorkspacePath(filePath);
      if (fs.existsSync(abs)) {
        const guard = requireConfirm(confirm, `overwriting existing file "${filePath}"`);
        if (guard) return guard;
      }
      await fs.promises.mkdir(path.dirname(abs), { recursive: true });
      await fs.promises.writeFile(abs, content, 'utf8');
      return { status: 'success', result: { path: toRelWorkspace(abs), bytes: Buffer.byteLength(content, 'utf8') } };
    },
  }),

  createTool(GROUP, {
    name: 'append_workspace_file',
    description: 'Use when appending text lines to a file inside workspace/.',
    parameters: z.object({
      filePath: z.string().min(1),
      content: z.string().max(100000),
      addNewline: z.boolean().optional(),
    }),
    execute: async ({ filePath, content, addNewline = true }) => {
      const abs = resolveWorkspacePath(filePath);
      await fs.promises.mkdir(path.dirname(abs), { recursive: true });
      const prefix = addNewline && fs.existsSync(abs) ? '\n' : '';
      await fs.promises.appendFile(abs, `${prefix}${content}`, 'utf8');
      return { status: 'success', result: { path: toRelWorkspace(abs), appendedBytes: Buffer.byteLength(content, 'utf8') } };
    },
  }),

  createTool(GROUP, {
    name: 'rename_workspace_file',
    description: 'Use when renaming or moving a file or folder inside workspace/ (overwriting target requires confirm: true).',
    parameters: z.object({
      fromPath: z.string().min(1),
      toPath: z.string().min(1),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ fromPath, toPath, confirm }) => {
      const src = resolveWorkspacePath(fromPath);
      const dst = resolveWorkspacePath(toPath);
      if (!fs.existsSync(src)) return { status: 'error', message: `Source "${fromPath}" not found.` };
      if (fs.existsSync(dst)) {
        const guard = requireConfirm(confirm, `overwriting "${toPath}"`);
        if (guard) return guard;
      }
      await fs.promises.mkdir(path.dirname(dst), { recursive: true });
      await fs.promises.rename(src, dst);
      return { status: 'success', result: { from: toRelWorkspace(src), to: toRelWorkspace(dst) } };
    },
  }),

  createTool(GROUP, {
    name: 'copy_workspace_file',
    description: 'Use when copying a file inside workspace/ to a new relative path.',
    parameters: z.object({
      fromPath: z.string().min(1),
      toPath: z.string().min(1),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ fromPath, toPath, confirm }) => {
      const src = resolveWorkspacePath(fromPath);
      const dst = resolveWorkspacePath(toPath);
      if (!fs.existsSync(src) || fs.statSync(src).isDirectory()) {
        return { status: 'error', message: `Source file "${fromPath}" not found.` };
      }
      if (fs.existsSync(dst)) {
        const guard = requireConfirm(confirm, `overwriting "${toPath}"`);
        if (guard) return guard;
      }
      await fs.promises.mkdir(path.dirname(dst), { recursive: true });
      await fs.promises.copyFile(src, dst);
      return { status: 'success', result: { from: toRelWorkspace(src), to: toRelWorkspace(dst) } };
    },
  }),

  createTool(GROUP, {
    name: 'delete_workspace_file',
    description: 'Use when deleting a file inside workspace/ after user confirmation (confirm: true).',
    parameters: z.object({
      filePath: z.string().min(1),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ filePath, confirm }) => {
      const guard = requireConfirm(confirm, `deleting workspace file "${filePath}"`);
      if (guard) return guard;
      const abs = resolveWorkspacePath(filePath);
      if (!fs.existsSync(abs)) return { status: 'error', message: `File "${filePath}" not found.` };
      if (fs.statSync(abs).isDirectory()) return { status: 'error', message: 'Cannot delete a directory with delete_workspace_file.' };
      await fs.promises.unlink(abs);
      return { status: 'success', result: { deleted: toRelWorkspace(abs) } };
    },
  }),

  createTool(GROUP, {
    name: 'search_files_by_name',
    description: 'Use when finding files inside workspace/ whose filename contains a search string.',
    parameters: z.object({ query: z.string().min(1).max(120) }),
    execute: ({ query }) => {
      const root = resolveWorkspacePath('.', { allowRoot: true });
      const q = query.trim().toLowerCase();
      const matches = walkFiles(root)
        .filter((f) => path.basename(f).toLowerCase().includes(q))
        .map(toRelWorkspace);
      return { status: 'success', result: matches };
    },
  }),

  createTool(GROUP, {
    name: 'search_inside_files',
    description: 'Use when searching for matching text inside files located in workspace/.',
    parameters: z.object({ query: z.string().min(1).max(200), maxMatches: z.number().int().min(1).max(100).optional() }),
    execute: ({ query, maxMatches = 25 }) => {
      const root = resolveWorkspacePath('.', { allowRoot: true });
      const q = query.toLowerCase();
      const hits = [];
      for (const file of walkFiles(root)) {
        if (hits.length >= maxMatches) break;
        const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
        lines.forEach((line, idx) => {
          if (hits.length < maxMatches && line.toLowerCase().includes(q)) {
            hits.push({ file: toRelWorkspace(file), line: idx + 1, text: line.trim().slice(0, 160) });
          }
        });
      }
      return { status: 'success', result: hits };
    },
  }),

  createTool(GROUP, {
    name: 'get_file_info',
    description: 'Use when checking size, modified timestamp, and type of a file or folder inside workspace/.',
    parameters: z.object({ filePath: z.string().min(1) }),
    execute: ({ filePath }) => {
      const abs = resolveWorkspacePath(filePath);
      if (!fs.existsSync(abs)) return { status: 'error', message: `"${filePath}" not found in workspace/.` };
      const st = fs.statSync(abs);
      return {
        status: 'success',
        result: {
          path: toRelWorkspace(abs),
          type: st.isDirectory() ? 'folder' : 'file',
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'create_workspace_folder',
    description: 'Use when creating a new subfolder inside workspace/.',
    parameters: z.object({ folderPath: z.string().min(1) }),
    execute: async ({ folderPath }) => {
      const abs = resolveWorkspacePath(folderPath);
      await fs.promises.mkdir(abs, { recursive: true });
      return { status: 'success', result: { folder: toRelWorkspace(abs) } };
    },
  }),

  createTool(GROUP, {
    name: 'preview_workspace_csv',
    description: 'Use when previewing column headers and the first N rows of a CSV file in workspace/.',
    parameters: z.object({ filePath: z.string().min(1), rows: z.number().int().min(1).max(50).optional() }),
    execute: ({ filePath, rows = 5 }) => {
      const abs = resolveWorkspacePath(filePath);
      if (!fs.existsSync(abs)) return { status: 'error', message: `CSV file "${filePath}" not found.` };
      const parsed = parseCsvRows(fs.readFileSync(abs, 'utf8'));
      const headers = parsed[0] || [];
      const dataRows = parsed.slice(1, 1 + rows);
      return { status: 'success', result: { headers, totalRows: Math.max(0, parsed.length - 1), preview: dataRows } };
    },
  }),

  createTool(GROUP, {
    name: 'read_workspace_json',
    description: 'Use when reading and parsing a JSON file stored inside workspace/.',
    parameters: z.object({ filePath: z.string().min(1) }),
    execute: ({ filePath }) => {
      const abs = resolveWorkspacePath(filePath);
      if (!fs.existsSync(abs)) return { status: 'error', message: `JSON file "${filePath}" not found.` };
      return { status: 'success', result: JSON.parse(fs.readFileSync(abs, 'utf8')) };
    },
  }),

  createTool(GROUP, {
    name: 'count_file_lines',
    description: 'Use when counting lines, non-empty lines, and words in a workspace/ file.',
    parameters: z.object({ filePath: z.string().min(1) }),
    execute: ({ filePath }) => {
      const abs = resolveWorkspacePath(filePath);
      if (!fs.existsSync(abs)) return { status: 'error', message: `File "${filePath}" not found.` };
      const text = fs.readFileSync(abs, 'utf8');
      const lines = text === '' ? [] : text.split(/\r?\n/);
      return {
        status: 'success',
        result: {
          path: toRelWorkspace(abs),
          totalLines: lines.length,
          nonEmptyLines: lines.filter((l) => l.trim().length > 0).length,
          words: text.trim() ? text.trim().split(/\s+/).length : 0,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'zip_workspace_folder',
    description: 'Use when compressing a folder inside workspace/ into a .zip archive inside workspace/.',
    parameters: z.object({
      folderPath: z.string().optional(),
      outputZipPath: z.string().min(1),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ folderPath = '.', outputZipPath, confirm }) => {
      const srcDir = resolveWorkspacePath(folderPath, { allowRoot: true });
      if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) {
        return { status: 'error', message: `Folder "${folderPath}" not found inside workspace/.` };
      }
      const zipRel = outputZipPath.endsWith('.zip') ? outputZipPath : `${outputZipPath}.zip`;
      const zipAbs = resolveWorkspacePath(zipRel);
      if (fs.existsSync(zipAbs)) {
        const guard = requireConfirm(confirm, `overwriting existing zip "${zipRel}"`);
        if (guard) return guard;
      }
      const files = walkFiles(srcDir).filter((f) => path.resolve(f) !== path.resolve(zipAbs));
      const entries = files.map((f) => ({
        name: path.relative(srcDir, f).replace(/\\/g, '/'),
        data: fs.readFileSync(f),
      }));
      const zipBuf = buildZipBuffer(entries);
      await fs.promises.mkdir(path.dirname(zipAbs), { recursive: true });
      await fs.promises.writeFile(zipAbs, zipBuf);
      return { status: 'success', result: { zipPath: toRelWorkspace(zipAbs), fileCount: entries.length, sizeBytes: zipBuf.length } };
    },
  }),
];
