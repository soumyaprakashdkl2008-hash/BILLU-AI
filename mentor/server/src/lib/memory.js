import db from '../db.js';

export const CATEGORIES = ['goal', 'preference', 'habit', 'weakness', 'fact'];

export async function upsertMemory(userId, { category, key, value, source = 'agent', confidence = 0.8 }) {
  await db.prepare(`
    INSERT INTO memories(user_id, category, key, value, source, confidence)
    VALUES(?,?,?,?,?,?)
    ON CONFLICT(user_id, key) DO UPDATE SET
      category=excluded.category, value=excluded.value, source=excluded.source,
      confidence=excluded.confidence, updated_at=CURRENT_TIMESTAMP`)
    .run(userId, category, key, String(value), source, confidence);
}

export const listMemories = async (userId, category) =>
  category
    ? await db.prepare('SELECT * FROM memories WHERE user_id=? AND category=? ORDER BY updated_at DESC').all(userId, category)
    : await db.prepare('SELECT * FROM memories WHERE user_id=? ORDER BY updated_at DESC').all(userId);
