import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

const { Pool } = pg;
const here = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.resolve(process.env.DB_PATH || path.join(here, '..', 'mentor.db'));
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL must point to the Supabase Postgres database.');
}

const schema = fs.readFileSync(path.join(here, '..', 'src', 'schema.postgres.sql'), 'utf8');
const source = new DatabaseSync(sourcePath, { readOnly: true });
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
  max: 1,
});
const tables = [
  ['users', ['id', 'email', 'password_hash', 'created_at']],
  ['memories', ['id', 'user_id', 'category', 'key', 'value', 'confidence', 'source', 'created_at', 'updated_at']],
  ['plans', ['id', 'user_id', 'version', 'status', 'items_json', 'created_at']],
  ['progress_logs', ['id', 'user_id', 'topic', 'minutes', 'score', 'note', 'date']],
  ['reminders', ['id', 'user_id', 'text', 'due_at', 'status']],
  ['suggestions', ['id', 'user_id', 'kind', 'text', 'action_goal', 'dismissed', 'created_at']],
  ['agent_runs', ['id', 'user_id', 'goal', 'trace_json', 'status', 'created_at']],
];

try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(schema);
    for (const [table, columns] of tables) {
      const rows = source.prepare(`SELECT ${columns.join(', ')} FROM ${table}`).all();
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
      const insert = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;
      let copied = 0;
      for (const row of rows) {
        const values = columns.map((column) =>
          column === 'dismissed' ? Boolean(row[column]) : row[column]);
        const result = await client.query(insert, values);
        copied += result.rowCount;
      }
      if (table !== 'agent_runs') {
        await client.query(
          `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM ${table}`,
        );
      }
      console.log(`${table}: ${copied} row(s) copied`);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
} finally {
  source.close();
  await pool.end();
}
