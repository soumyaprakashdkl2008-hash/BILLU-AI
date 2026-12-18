import { Router } from 'express';
import { z } from 'zod';
import db from '../db.js';
import { validate } from '../middleware/auth.js';
import { CATEGORIES, listMemories, upsertMemory } from '../lib/memory.js';

const r = Router();
const body = z.object({ category: z.enum(CATEGORIES), key: z.string().min(1).max(60), value: z.string().min(1).max(300) });

r.get('/', (req, res) => res.json(listMemories(req.user.id)));

r.post('/', validate(body), (req, res) => {
  upsertMemory(req.user.id, { ...req.body, source: 'user', confidence: 1 });
  res.json(listMemories(req.user.id));
});

r.patch('/:id', validate(body.partial()), (req, res) => {
  const m = db.prepare('SELECT * FROM memories WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!m) return res.status(404).json({ error: 'Memory not found' });
  const n = { ...m, ...req.body };
  if (n.key !== m.key && db.prepare('SELECT 1 FROM memories WHERE user_id=? AND key=? AND id!=?').get(req.user.id, n.key, m.id)) {
    return res.status(409).json({ error: `A memory with key "${n.key}" already exists` });
  }
  db.prepare("UPDATE memories SET category=?, key=?, value=?, source='user (edited)', confidence=1, updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?")
    .run(n.category, n.key, n.value, m.id, req.user.id);
  res.json(listMemories(req.user.id));
});

r.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM memories WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json(listMemories(req.user.id));
});

export default r;
