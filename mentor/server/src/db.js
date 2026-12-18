import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = process.env.DB_PATH || 'mentor.db';
if (dbPath !== ':memory:') {
  fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
}

const raw = new DatabaseSync(dbPath);
raw.exec('PRAGMA journal_mode = WAL;');
raw.exec('PRAGMA busy_timeout = 5000;');
raw.exec('PRAGMA foreign_keys = ON;');

raw.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS memories(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  category TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
  confidence REAL DEFAULT 0.8, source TEXT DEFAULT 'agent',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, key));
CREATE TABLE IF NOT EXISTS plans(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, version INTEGER NOT NULL,
  status TEXT DEFAULT 'active', items_json TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS progress_logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, topic TEXT NOT NULL,
  minutes INTEGER NOT NULL, score REAL, note TEXT, date TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reminders(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, text TEXT NOT NULL,
  due_at TEXT NOT NULL, status TEXT DEFAULT 'pending');
CREATE TABLE IF NOT EXISTS suggestions(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL,
  text TEXT NOT NULL, action_goal TEXT, dismissed INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS agent_runs(
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, goal TEXT NOT NULL,
  trace_json TEXT DEFAULT '[]', status TEXT DEFAULT 'running',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
`);

const db = {
  prepare(sql) {
    const stmt = raw.prepare(sql);
    return {
      get: (...args) => stmt.get(...args),
      all: (...args) => stmt.all(...args),
      run: (...args) => {
        const res = stmt.run(...args);
        return {
          changes: Number(res.changes),
          lastInsertRowid: Number(res.lastInsertRowid),
        };
      },
    };
  },
  exec: (sql) => raw.exec(sql),
  pragma: (directive) => raw.exec(`PRAGMA ${directive};`),
  transaction(fn) {
    return (...args) => {
      raw.exec('BEGIN');
      try {
        const result = fn(...args);
        raw.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          raw.exec('ROLLBACK');
        } catch {
          // ignore rollback failure if already aborted
        }
        throw err;
      }
    };
  },
  close: () => raw.close(),
};

export default db;
