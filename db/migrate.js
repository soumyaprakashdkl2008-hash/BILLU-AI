import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  dbAddChatMessage,
  dbCreateChat,
  dbLoadProfile,
  dbSaveProfile,
  dbUpsertNoteMeta,
  dbUpsertTask,
  getDb,
  PROJECT_ROOT,
} from './database.js';
import { normalizeProfile } from '../memory.js';
import { DEFAULT_KNOWLEDGE_DIR, listKnowledgeFiles } from '../knowledge.js';

/** Idempotently import existing JSON profiles, tasks, notes metadata, and optional chat exports into SQLite. */
export function runMigration({
  dbPath,
  profileFile = path.join(PROJECT_ROOT, 'profile.json'),
  profilesDir = path.join(PROJECT_ROOT, 'profiles'),
  notesTodosFile = path.join(PROJECT_ROOT, 'data', 'notes_todos.json'),
  knowledgeDir = DEFAULT_KNOWLEDGE_DIR,
  chatsJson = null,
} = {}) {
  const db = getDb(dbPath);
  const report = { profilesImported: 0, tasksImported: 0, notesSynced: 0, chatsImported: 0 };

  const importOneProfile = (userId, filePath) => {
    if (!fs.existsSync(filePath)) return;
    if (dbLoadProfile(userId, db)) return; // Already in SQLite
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      dbSaveProfile(userId, normalizeProfile(parsed), db);
      report.profilesImported += 1;
    } catch {
      // Skip corrupt legacy JSON cleanly
    }
  };

  // 1. Default guest profile (user1) + per-user legacy profiles/*.json
  importOneProfile('user1', profileFile);
  if (fs.existsSync(profilesDir)) {
    for (const entry of fs.readdirSync(profilesDir)) {
      if (!entry.endsWith('.json')) continue;
      const uid = entry.slice(0, -5);
      importOneProfile(uid, path.join(profilesDir, entry));
    }
  }

  // 2. Tasks from data/notes_todos.json
  if (fs.existsSync(notesTodosFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(notesTodosFile, 'utf-8'));
      const tasks = Array.isArray(raw?.tasks) ? raw.tasks : [];
      for (const t of tasks) {
        if (!t?.title) continue;
        const exists = t.id ? db.prepare('SELECT id FROM tasks WHERE id = ?').get(t.id) : null;
        if (!exists) {
          dbUpsertTask('user1', t, db);
          report.tasksImported += 1;
        }
      }
    } catch {}
  }

  // 3. Knowledge folder files metadata
  for (const full of listKnowledgeFiles(knowledgeDir)) {
    const name = path.relative(knowledgeDir, full).replace(/\\/g, '/');
    const st = fs.statSync(full);
    const buf = fs.readFileSync(full);
    const checksum = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
    dbUpsertNoteMeta({ name, sizeBytes: st.size, modifiedAt: st.mtime.toISOString(), checksum }, db);
    report.notesSynced += 1;
  }

  // 4. Optional exported browser chats JSON
  if (chatsJson && Array.isArray(chatsJson.chats)) {
    const targetUser = chatsJson.userId || 'user1';
    for (const c of chatsJson.chats) {
      if (!c?.id) continue;
      const existing = db.prepare('SELECT id FROM chats WHERE id = ?').get(c.id);
      if (existing) continue;
      dbCreateChat(targetUser, { id: c.id, title: c.title || 'Imported Chat' }, db);
      for (const m of c.messages || []) {
        dbAddChatMessage(
          targetUser,
          c.id,
          { role: m.role === 'me' ? 'user' : m.role || 'assistant', content: m.text || m.content || '', files: m.files || [], createdAt: m.ts },
          db
        );
      }
      report.chatsImported += 1;
    }
  }

  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = runMigration();
  console.log('BILLU AI SQLite migration completed:', res);
}
