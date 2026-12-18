import { Router } from 'express';
import { z } from 'zod';
import db from '../db.js';
import { validate } from '../middleware/auth.js';
import { adherence } from '../lib/adherence.js';
import { today } from '../lib/util.js';
import { asyncHandler } from '../lib/asyncHandler.js';

const r = Router();
const log = z.object({ topic: z.string().min(1), minutes: z.number().int().positive().max(1000), score: z.number().min(0).max(100).optional(), note: z.string().max(300).optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

r.get('/', asyncHandler(async (req, res) => {
  const logs = await db.prepare('SELECT * FROM progress_logs WHERE user_id=? ORDER BY date DESC, id DESC LIMIT 60').all(req.user.id);
  const a = await adherence(req.user.id);
  res.json({ logs, adherence: a && { ...a, items: undefined } });
}));

r.post('/', validate(log), asyncHandler(async (req, res) => {
  const { topic, minutes, score, note, date } = req.body;
  await db.prepare('INSERT INTO progress_logs(user_id,topic,minutes,score,note,date) VALUES(?,?,?,?,?,?)')
    .run(req.user.id, topic, minutes, score ?? null, note ?? null, date || today());
  res.json({ ok: true });
}));

r.delete('/:id', asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM progress_logs WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
}));

r.get('/plans', asyncHandler(async (req, res) => {
  const rows = await db.prepare('SELECT id, version, status, items_json, created_at FROM plans WHERE user_id=? ORDER BY version DESC').all(req.user.id);
  res.json(rows.map(({ items_json, ...p }) => {
    let items = [];
    try { items = JSON.parse(items_json); } catch { items = []; }
    return { ...p, items };
  }));
}));

export default r;
