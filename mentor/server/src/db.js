import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

const { Pool } = pg;
const dbPath = process.env.DB_PATH || 'mentor.db';
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
      max: 1,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 10000,
    })
  : null;

let raw;
if (!pool) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  raw = new DatabaseSync(dbPath);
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
}

function postgresSql(sql) {
  let index = 0;
  return sql
    .replace(/date\(created_at\)\s*=\s*date\('now'\)/gi, 'created_at::date = CURRENT_DATE')
    .replace(/\bdismissed\s*=\s*0\b/gi, 'dismissed = false')
    .replace(/\?/g, () => `$${++index}`);
}

function createDb(client = pool) {
  return {
    prepare(sql) {
      return {
        async get(...args) {
          if (!pool) return raw.prepare(sql).get(...args);
          const result = await client.query(postgresSql(sql), args);
          return result.rows[0];
        },
        async all(...args) {
          if (!pool) return raw.prepare(sql).all(...args);
          const result = await client.query(postgresSql(sql), args);
          return result.rows;
        },
        async run(...args) {
          if (!pool) {
            const result = raw.prepare(sql).run(...args);
            return {
              changes: Number(result.changes),
              lastInsertRowid: Number(result.lastInsertRowid),
            };
          }
          const result = await client.query(postgresSql(sql), args);
          return {
            changes: Number(result.rowCount),
            lastInsertRowid: Number(result.rows[0]?.id || 0),
          };
        },
      };
    },
  };
}

const db = {
  ...createDb(),
  isPostgres: Boolean(pool),
  async transaction(fn) {
    if (!pool) {
      raw.exec('BEGIN');
      try {
        const result = await fn(createDb(null));
        raw.exec('COMMIT');
        return result;
      } catch (error) {
        try {
          raw.exec('ROLLBACK');
        } catch {
          // The transaction may already have rolled back.
        }
        throw error;
      }
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(createDb(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },
  async close() {
    if (pool) await pool.end();
    else raw.close();
  },
};

export default db;
