import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import db from '../db.js';
import { validate } from '../middleware/auth.js';
import { runAgent } from '../agent/run.js';

const r = Router();

async function stream(res, { userId, goal, runId, resume }) {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  let closed = false;
  res.on('close', () => { closed = true; });
  const send = (event, data) => {
    if (!closed && !res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };
  const row = db.prepare('SELECT trace_json FROM agent_runs WHERE id=?').get(runId);
  const trace = row ? JSON.parse(row.trace_json) : [];
  let status = 'completed';
  send('run', { runId });
  try {
    for await (const { event, data } of runAgent({ userId, goal, runId, resume })) {
      if (event === 'trace') trace.push(data);
      if (event === 'interrupt') status = 'waiting';
      send(event, data);
    }
  } catch (e) {
    console.error('agent error', e);
    status = 'failed';
    send('error', { message: e.message?.includes('API key') ? 'LLM API key is missing or invalid on the server' : e.message });
  }
  db.prepare('UPDATE agent_runs SET trace_json=?, status=? WHERE id=?').run(JSON.stringify(trace), status, runId);
  send('done', { status });
  if (!res.writableEnded) res.end();
}

r.post('/run', validate(z.object({ goal: z.string().min(3).max(1000) })), (req, res) => {
  const runId = crypto.randomUUID();
  db.prepare('INSERT INTO agent_runs(id,user_id,goal) VALUES(?,?,?)').run(runId, req.user.id, req.body.goal);
  stream(res, { userId: req.user.id, goal: req.body.goal, runId });
});

r.post('/resume', validate(z.object({ runId: z.string(), resume: z.any() })), (req, res) => {
  const run = db.prepare('SELECT * FROM agent_runs WHERE id=? AND user_id=?').get(req.body.runId, req.user.id);
  if (!run || run.status !== 'waiting') return res.status(400).json({ error: 'This run is not waiting for input' });
  db.prepare("UPDATE agent_runs SET status='running' WHERE id=?").run(run.id);
  stream(res, { userId: req.user.id, goal: run.goal, runId: run.id, resume: req.body.resume });
});

r.get('/runs', (req, res) => {
  res.json(db.prepare('SELECT id, goal, status, created_at FROM agent_runs WHERE user_id=? ORDER BY created_at DESC LIMIT 20').all(req.user.id));
});

r.get('/runs/:id', (req, res) => {
  const run = db.prepare('SELECT * FROM agent_runs WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!run) return res.status(404).json({ error: 'Run not found' });
  res.json({ ...run, trace: JSON.parse(run.trace_json) });
});

export default r;
