import fs from 'node:fs';
import path from 'node:path';
import {
  dbAddChatMessage,
  dbCreateChat,
  dbGetChatMessages,
  dbGetUserSettings,
  dbListChats,
  dbListTasks,
  dbLoadProfile,
  dbSaveProfile,
  dbSetUserSettings,
  dbUpsertNoteMeta,
  dbUpsertTask,
  getDb,
  PROJECT_ROOT,
} from './database.js';
import { loadFeatureFlags, saveFeatureFlags } from '../config/features.js';
import { DEFAULT_KNOWLEDGE_DIR, listKnowledgeFiles } from '../knowledge.js';
import { buildZipBuffer, extractZipEntries } from '../lib/zip.js';
import { clearProfileCache } from '../memory.js';

const WORKSPACE_DIR = path.join(PROJECT_ROOT, 'workspace');

function walkWorkspace(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkWorkspace(full, out);
    else if (entry.isFile() && !entry.name.toLowerCase().startsWith('.env')) out.push(full);
  }
  return out;
}

/** Package a user's SQLite data, feature flags, knowledge notes, and workspace files into a ZIP Buffer. */
export function exportBackupZip(userId = 'user1') {
  const db = getDb();
  const profile = dbLoadProfile(userId, db) || {};
  const chats = dbListChats(userId, db).map((c) => ({
    ...c,
    messages: dbGetChatMessages(userId, c.id, db),
  }));
  const tasks = dbListTasks(userId, db);
  const settings = dbGetUserSettings(userId, db);

  const entries = [
    {
      name: 'manifest.json',
      data: JSON.stringify(
        {
          app: 'BILLU AI',
          backupVersion: 1,
          exportedAt: new Date().toISOString(),
          userId,
          counts: { chats: chats.length, tasks: tasks.length },
        },
        null,
        2
      ),
    },
    {
      name: 'database_export.json',
      data: JSON.stringify({ profile, chats, tasks, settings }, null, 2),
    },
    {
      name: 'features.json',
      data: JSON.stringify(loadFeatureFlags(), null, 2),
    },
  ];

  for (const full of listKnowledgeFiles(DEFAULT_KNOWLEDGE_DIR)) {
    const rel = path.relative(DEFAULT_KNOWLEDGE_DIR, full).replace(/\\/g, '/');
    entries.push({ name: `knowledge/${rel}`, data: fs.readFileSync(full) });
  }

  for (const full of walkWorkspace(WORKSPACE_DIR)) {
    const rel = path.relative(WORKSPACE_DIR, full).replace(/\\/g, '/');
    entries.push({ name: `workspace/${rel}`, data: fs.readFileSync(full) });
  }

  return buildZipBuffer(entries);
}

/** Safely resolve a backup entry path under targetBase without allowing traversal or .env files. */
function safeTargetUnder(baseDir, relPath) {
  const cleaned = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\0') || path.isAbsolute(cleaned)) {
    return null;
  }
  const baseName = path.basename(cleaned).toLowerCase();
  if (baseName === '.env' || baseName.startsWith('.env.')) return null;

  const resolvedBase = path.resolve(baseDir);
  const resolved = path.resolve(resolvedBase, cleaned);
  if (resolved !== resolvedBase && !resolved.startsWith(resolvedBase + path.sep)) return null;
  return resolved;
}

/** Restore SQLite user data, feature flags, notes, and workspace files from a backup ZIP Buffer. */
export function importBackupZip(userId, zipBuffer, { confirm = false } = {}) {
  if (confirm !== true) {
    throw new Error('Explicit confirmation (confirm: true) is required to import a backup.');
  }

  const entries = extractZipEntries(zipBuffer);
  const db = getDb();
  const stats = { chatsRestored: 0, messagesRestored: 0, tasksRestored: 0, notesRestored: 0, workspaceRestored: 0 };

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, '/');

    if (cleanName === 'database_export.json') {
      const data = JSON.parse(entry.data.toString('utf-8'));
      if (data.profile) {
        dbSaveProfile(userId, data.profile, db);
        clearProfileCache();
      }
      if (data.settings && typeof data.settings === 'object') {
        dbSetUserSettings(userId, data.settings, db);
      }
      for (const t of data.tasks || []) {
        if (t?.title) {
          dbUpsertTask(userId, t, db);
          stats.tasksRestored += 1;
        }
      }
      for (const c of data.chats || []) {
        if (!c?.id) continue;
        const existing = db.prepare('SELECT id FROM chats WHERE id = ?').get(c.id);
        const targetChatId = existing ? `${c.id}_restored_${Date.now().toString(36)}` : c.id;
        dbCreateChat(userId, { id: targetChatId, title: c.title || 'Restored Chat' }, db);
        stats.chatsRestored += 1;
        for (const m of c.messages || []) {
          dbAddChatMessage(
            userId,
            targetChatId,
            { role: m.role || 'assistant', content: m.content || '', files: m.files || [], createdAt: m.createdAt },
            db
          );
          stats.messagesRestored += 1;
        }
      }
    } else if (cleanName === 'features.json') {
      try {
        saveFeatureFlags(JSON.parse(entry.data.toString('utf-8')));
      } catch {}
    } else if (cleanName.startsWith('knowledge/')) {
      const rel = cleanName.slice('knowledge/'.length);
      if (!/\.(txt|md)$/i.test(rel)) continue;
      const dest = safeTargetUnder(DEFAULT_KNOWLEDGE_DIR, path.basename(rel));
      if (!dest) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, entry.data);
      const st = fs.statSync(dest);
      dbUpsertNoteMeta({ name: path.basename(dest), sizeBytes: st.size, modifiedAt: st.mtime.toISOString() }, db);
      stats.notesRestored += 1;
    } else if (cleanName.startsWith('workspace/')) {
      const rel = cleanName.slice('workspace/'.length);
      const dest = safeTargetUnder(WORKSPACE_DIR, rel);
      if (!dest) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, entry.data);
      stats.workspaceRestored += 1;
    }
  }

  return stats;
}
