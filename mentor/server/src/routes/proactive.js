import { Router } from 'express';
import db from '../db.js';
import { runProactiveFor } from '../jobs/proactive.js';
import { adherence } from '../lib/adherence.js';
import { today } from '../lib/util.js';

const r = Router();

r.get('/feed', (req, res) => {
  const ad = adherence(req.user.id);
  res.json({
    suggestions: db.prepare('SELECT * FROM suggestions WHERE user_id=? AND dismissed=0 ORDER BY id DESC LIMIT 10').all(req.user.id),
    reminders: db.prepare("SELECT * FROM reminders WHERE user_id=? AND status='pending' ORDER BY due_at LIMIT 20").all(req.user.id),
    today: ad ? ad.items.filter((i) => i.date === today()) : [],
    adherence: ad && { ...ad, items: undefined },
  });
});

r.post('/run', async (req, res) => {
  try { res.json(await runProactiveFor(req.user.id, { force: true })); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

r.post('/suggestions/:id/dismiss', (req, res) => {
  db.prepare('UPDATE suggestions SET dismissed=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

r.post('/reminders/:id/done', (req, res) => {
  db.prepare("UPDATE reminders SET status='done' WHERE id=? AND user_id=?").run(req.params.id, req.user.id);
  res.json({ ok: true });
});

export default r;
