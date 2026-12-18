import { Router } from 'express';
import { z } from 'zod';
import db from '../db.js';
import { validate } from '../middleware/auth.js';
import { CATEGORIES, listMemories, upsertMemory } from '../lib/memory.js';
import { asyncHandler } from '../lib/asyncHandler.js';

const r = Router();
const body = z.object({ category: z.enum(CATEGORIES), key: z.string().min(1).max(60), value: z.string().min(1).max(300) });

r.get('/', asyncHandler(async (req, res) => res.json(await listMemories(req.user.id))));

r.post('/', validate(body), asyncHandler(async (req, res) => {
  await upsertMemory(req.user.id, { ...req.body, source: 'user', confidence: 1 });
  res.json(await listMemories(req.user.id));
}));

r.patch('/:id', validate(body.partial()), asyncHandler(async (req, res) => {
  const m = await db.prepare('SELECT * FROM memories WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!m) return res.status(404).json({ error: 'Memory not found' });
  const n = { ...m, ...req.body };
  if (n.key !== m.key && await db.prepare('SELECT 1 FROM memories WHERE user_id=? AND key=? AND id!=?').get(req.user.id, n.key, m.id)) {
    return res.status(409).json({ error: `A memory with key "${n.key}" already exists` });
  }
  await db.prepare("UPDATE memories SET category=?, key=?, value=?, source='user (edited)', confidence=1, updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?")
    .run(n.category, n.key, n.value, m.id, req.user.id);
  res.json(await listMemories(req.user.id));
}));

r.delete('/:id', asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM memories WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json(await listMemories(req.user.id));
}));

export default r;
