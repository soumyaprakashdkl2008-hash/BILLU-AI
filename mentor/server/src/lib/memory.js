import db from '../db.js';

export const CATEGORIES = ['goal', 'preference', 'habit', 'weakness', 'fact'];

export function upsertMemory(userId, { category, key, value, source = 'agent', confidence = 0.8 }) {
  db.prepare(`
    INSERT INTO memories(user_id, category, key, value, source, confidence)
    VALUES(?,?,?,?,?,?)
    ON CONFLICT(user_id, key) DO UPDATE SET
      category=excluded.category, value=excluded.value, source=excluded.source,
      confidence=excluded.confidence, updated_at=CURRENT_TIMESTAMP`)
    .run(userId, category, key, String(value), source, confidence);
}

export const listMemories = (userId, category) =>
  category
    ? db.prepare('SELECT * FROM memories WHERE user_id=? AND category=? ORDER BY updated_at DESC').all(userId, category)
    : db.prepare('SELECT * FROM memories WHERE user_id=? ORDER BY updated_at DESC').all(userId);
