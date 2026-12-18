import { getDb } from './db/database.js';
import { loadFeatureFlags } from './config/features.js';

const SENSITIVE_RE = /(AIza[0-9A-Za-z_-]{20,}|GEMINI_API_KEY|password|secret|Bearer\s+[A-Za-z0-9._-]+)/gi;

export function sanitizeLogDetail(text) {
  return String(text ?? '')
    .replace(SENSITIVE_RE, '[REDACTED]')
    .slice(0, 1000);
}

/** Write a structured operational log entry to SQLite (honors config/features.json logging flag). */
export function logEvent({
  level = 'info',
  category = 'system',
  userId = 'system',
  toolName = '',
  action = '',
  durationMs = 0,
  status = 'ok',
  detail = '',
} = {}) {
  try {
    const flags = loadFeatureFlags();
    if (flags.logging === false) return;
    const db = getDb();
    db.prepare(
      `INSERT INTO logs (level, category, user_id, tool_name, action, duration_ms, status, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(level),
      String(category),
      String(userId || 'system').slice(0, 80),
      String(toolName || '').slice(0, 80),
      String(action || '').slice(0, 120),
      Math.max(0, Math.round(Number(durationMs) || 0)),
      String(status || 'ok').slice(0, 40),
      sanitizeLogDetail(detail),
      new Date().toISOString()
    );
  } catch {
    // Logging must never crash core application execution.
  }
}

/** Query SQLite logs with optional filters for the admin-only Logs view. */
export function queryLogs({ level = '', category = '', limit = 100 } = {}) {
  const db = getDb();
  const clauses = [];
  const params = [];
  if (level) {
    clauses.push('level = ?');
    params.push(String(level));
  }
  if (category) {
    clauses.push('category = ?');
    params.push(String(category));
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 100));
  const rows = db.prepare(`SELECT * FROM logs ${where} ORDER BY id DESC LIMIT ?`).all(...params, safeLimit);

  const summary = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN level = 'error' THEN 1 ELSE 0 END) AS errors,
              SUM(CASE WHEN category = 'tool' THEN 1 ELSE 0 END) AS toolCalls,
              ROUND(AVG(duration_ms), 1) AS avgDurationMs
       FROM logs`
    )
    .get();

  return { logs: rows, summary };
}

export function clearLogs() {
  getDb().exec('DELETE FROM logs;');
}
