import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const DEFAULT_DB_PATH = process.env.BILLU_DB_PATH || path.join(PROJECT_ROOT, 'data', 'billu.db');

let dbInstance = null;
let currentDbPath = '';

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT 'email',
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  interests TEXT NOT NULL DEFAULT '',
  goals TEXT NOT NULL DEFAULT '',
  learning_style TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT '',
  current_projects TEXT NOT NULL DEFAULT '',
  extra_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'New Chat',
  pinned INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chats_user ON chats(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  files_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, id ASC);

CREATE TABLE IF NOT EXISTS notes_meta (
  name TEXT PRIMARY KEY,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  modified_at TEXT NOT NULL,
  checksum TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium',
  due_date TEXT,
  recurrence TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id, done);

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  chat_id TEXT NOT NULL DEFAULT '',
  message_id INTEGER,
  rating INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT NOT NULL DEFAULT 'info',
  category TEXT NOT NULL DEFAULT 'system',
  user_id TEXT NOT NULL DEFAULT 'system',
  tool_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_created ON logs(created_at DESC);

CREATE TABLE IF NOT EXISTS universe_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  data_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_universe_items_user_kind ON universe_items(user_id, kind, updated_at DESC);
`;

/** Open (or create) the SQLite database and apply schema idempotently. */
export function getDb(dbPath = DEFAULT_DB_PATH) {
  if (dbInstance && currentDbPath === dbPath) return dbInstance;
  if (dbInstance) {
    try { dbInstance.close(); } catch {}
    dbInstance = null;
  }

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec(SCHEMA_SQL);
  dbInstance = db;
  currentDbPath = dbPath;
  return db;
}

/** Close database handle cleanly (for shutdown or isolated tests). */
export function closeDb() {
  if (dbInstance) {
    try { dbInstance.close(); } catch {}
    dbInstance = null;
    currentDbPath = '';
  }
}

// ---------- USERS & AUTH HELPERS ----------
export function countRegisteredUsers(db = getDb()) {
  const row = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE provider = 'email'").get();
  return Number(row?.cnt || 0);
}

export function getUserByEmail(email, db = getDb()) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase()) || null;
}

export function getUserById(id, db = getDb()) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(String(id)) || null;
}

export function createUser({ id, email, name, passwordHash = '', provider = 'email', role = 'user' }, db = getDb()) {
  const now = new Date().toISOString();
  const cleanEmail = email ? String(email).trim().toLowerCase() : null;
  const uid = id || `usr_${crypto.randomUUID().slice(0, 12)}`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, provider, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(uid, cleanEmail, String(name || '').trim(), passwordHash, provider, role, now, now);
  return getUserById(uid, db);
}

export function updateUserName(id, name, db = getDb()) {
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(String(name).trim(), now, String(id));
  return getUserById(id, db);
}

// ---------- PROFILE HELPERS ----------
const BASE_KEYS = new Set(['name', 'interests', 'goals', 'learningStyle', 'language', 'currentProjects']);

export function dbLoadProfile(userId = 'user1', db = getDb()) {
  const row = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(String(userId));
  if (!row) return null;
  let extra = {};
  try { extra = JSON.parse(row.extra_json || '{}'); } catch {}
  return {
    name: row.name || '',
    interests: row.interests || '',
    goals: row.goals || '',
    learningStyle: row.learning_style || '',
    language: row.language || '',
    currentProjects: row.current_projects || '',
    ...extra,
  };
}

export function dbSaveProfile(userId = 'user1', profile = {}, db = getDb()) {
  const now = new Date().toISOString();
  const extra = {};
  for (const [k, v] of Object.entries(profile)) {
    if (!BASE_KEYS.has(k) && v !== undefined && v !== null) extra[k] = v;
  }
  db.prepare(
    `INSERT INTO profiles (user_id, name, interests, goals, learning_style, language, current_projects, extra_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       name = excluded.name,
       interests = excluded.interests,
       goals = excluded.goals,
       learning_style = excluded.learning_style,
       language = excluded.language,
       current_projects = excluded.current_projects,
       extra_json = excluded.extra_json,
       updated_at = excluded.updated_at`
  ).run(
    String(userId),
    String(profile.name || ''),
    String(profile.interests || ''),
    String(profile.goals || ''),
    String(profile.learningStyle || ''),
    String(profile.language || ''),
    String(profile.currentProjects || ''),
    JSON.stringify(extra),
    now
  );
  return dbLoadProfile(userId, db);
}

// ---------- CHATS & MESSAGES HELPERS ----------
export function dbListChats(userId, db = getDb()) {
  const chats = db
    .prepare('SELECT id, user_id, title, pinned, summary, created_at, updated_at FROM chats WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC')
    .all(String(userId));
  return chats.map((c) => {
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM messages WHERE chat_id = ?').get(c.id);
    return { ...c, pinned: Boolean(c.pinned), messageCount: Number(countRow?.cnt || 0) };
  });
}

export function dbCreateChat(userId, { id, title = 'New Chat' } = {}, db = getDb()) {
  const now = new Date().toISOString();
  const cid = id || `chat_${crypto.randomUUID().slice(0, 12)}`;
  db.prepare(
    `INSERT OR IGNORE INTO chats (id, user_id, title, pinned, summary, created_at, updated_at)
     VALUES (?, ?, ?, 0, '', ?, ?)`
  ).run(cid, String(userId), String(title || 'New Chat').slice(0, 80), now, now);
  return db.prepare('SELECT * FROM chats WHERE id = ? AND user_id = ?').get(cid, String(userId));
}

export function dbRenameChat(userId, chatId, title, db = getDb()) {
  const now = new Date().toISOString();
  const res = db
    .prepare('UPDATE chats SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .run(String(title).trim().slice(0, 80), now, String(chatId), String(userId));
  return res.changes > 0;
}

export function dbDeleteChat(userId, chatId, db = getDb()) {
  const res = db.prepare('DELETE FROM chats WHERE id = ? AND user_id = ?').run(String(chatId), String(userId));
  return res.changes > 0;
}

export function dbGetChatMessages(userId, chatId, db = getDb()) {
  return db
    .prepare('SELECT id, role, content, files_json, created_at FROM messages WHERE chat_id = ? AND user_id = ? ORDER BY id ASC')
    .all(String(chatId), String(userId))
    .map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      files: JSON.parse(m.files_json || '[]'),
      createdAt: m.created_at,
    }));
}

export function dbAddChatMessage(userId, chatId, { role, content, files = [], createdAt }, db = getDb()) {
  const now = createdAt || new Date().toISOString();
  dbCreateChat(userId, { id: chatId }, db);
  db.prepare(
    `INSERT INTO messages (chat_id, user_id, role, content, files_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(String(chatId), String(userId), String(role), String(content), JSON.stringify(files || []), now);
  db.prepare('UPDATE chats SET updated_at = ? WHERE id = ? AND user_id = ?').run(now, String(chatId), String(userId));
}

export function dbClearUserChats(userId, db = getDb()) {
  db.prepare('DELETE FROM chats WHERE user_id = ?').run(String(userId));
}

// ---------- NOTES METADATA ----------
export function dbUpsertNoteMeta({ name, sizeBytes, modifiedAt, checksum = '' }, db = getDb()) {
  db.prepare(
    `INSERT INTO notes_meta (name, size_bytes, modified_at, checksum)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET
       size_bytes = excluded.size_bytes,
       modified_at = excluded.modified_at,
       checksum = excluded.checksum`
  ).run(name, Number(sizeBytes || 0), modifiedAt || new Date().toISOString(), checksum);
}

export function dbDeleteNoteMeta(name, db = getDb()) {
  db.prepare('DELETE FROM notes_meta WHERE name = ?').run(name);
}

// ---------- SETTINGS HELPERS ----------
export function dbGetUserSettings(userId, db = getDb()) {
  const rows = db.prepare('SELECT key, value_json FROM settings WHERE user_id = ?').all(String(userId));
  const out = {};
  for (const r of rows) {
    try { out[r.key] = JSON.parse(r.value_json); } catch {}
  }
  return out;
}

export function dbSetUserSettings(userId, entries = {}, db = getDb()) {
  const now = new Date().toISOString();
  const upsert = db.prepare(
    `INSERT INTO settings (user_id, key, value_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  );
  for (const [k, v] of Object.entries(entries)) {
    upsert.run(String(userId), String(k), JSON.stringify(v), now);
  }
  return dbGetUserSettings(userId, db);
}

// ---------- TASKS & FEEDBACK HELPERS ----------
export function dbListTasks(userId, db = getDb()) {
  return db
    .prepare('SELECT * FROM tasks WHERE user_id = ? ORDER BY done ASC, created_at DESC')
    .all(String(userId))
    .map((t) => ({ ...t, done: Boolean(t.done) }));
}

export function dbUpsertTask(userId, task, db = getDb()) {
  const now = task.createdAt || new Date().toISOString();
  const id = task.id || crypto.randomUUID().slice(0, 8);
  db.prepare(
    `INSERT INTO tasks (id, user_id, title, priority, due_date, recurrence, done, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       priority = excluded.priority,
       due_date = excluded.due_date,
       recurrence = excluded.recurrence,
       done = excluded.done`
  ).run(
    id,
    String(userId),
    String(task.title || '').trim(),
    String(task.priority || 'medium'),
    task.dueDate || null,
    String(task.recurrence || ''),
    task.done ? 1 : 0,
    now
  );
  return db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, String(userId));
}

export function dbAddFeedback(userId, { chatId = '', messageId = null, rating, comment = '' }, db = getDb()) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO feedback (user_id, chat_id, message_id, rating, comment, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(String(userId), String(chatId), messageId, Number(rating), String(comment), now);
}

// ---------- UNIVERSE WORKSPACE ITEMS ----------
export function dbListUniverseItems(userId, kind, db = getDb()) {
  const sql = kind
    ? 'SELECT * FROM universe_items WHERE user_id = ? AND kind = ? ORDER BY updated_at DESC'
    : 'SELECT * FROM universe_items WHERE user_id = ? ORDER BY updated_at DESC';
  const rows = kind ? db.prepare(sql).all(String(userId), String(kind)) : db.prepare(sql).all(String(userId));
  return rows.map((r) => {
    let data = {};
    try { data = JSON.parse(r.data_json || '{}'); } catch {}
    return {
      id: r.id,
      userId: r.user_id,
      kind: r.kind,
      title: r.title,
      data,
      updatedAt: r.updated_at,
      createdAt: r.created_at,
    };
  });
}

export function dbUpsertUniverseItem(userId, { id, kind, title = '', data = {} }, db = getDb()) {
  const now = new Date().toISOString();
  const itemId = id || `${kind}_${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    `INSERT INTO universe_items (id, user_id, kind, title, data_json, updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       data_json = excluded.data_json,
       updated_at = excluded.updated_at`
  ).run(itemId, String(userId), String(kind), String(title).slice(0, 180), JSON.stringify(data || {}), now, now);
  return dbListUniverseItems(userId, kind, db).find((x) => x.id === itemId);
}

export function dbDeleteUniverseItem(userId, id, db = getDb()) {
  const res = db.prepare('DELETE FROM universe_items WHERE id = ? AND user_id = ?').run(String(id), String(userId));
  return res.changes > 0;
}
