import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import db from '../db.js';
import { validate } from '../middleware/auth.js';
import { runAgent } from '../agent/run.js';
import { asyncHandler } from '../lib/asyncHandler.js';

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
  let trace = [];
  let status = 'completed';
  send('run', { runId });
  try {
    const row = await db.prepare('SELECT trace_json FROM agent_runs WHERE id=?').get(runId);
    trace = row ? JSON.parse(row.trace_json) : [];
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
  try {
    await db.prepare('UPDATE agent_runs SET trace_json=?, status=? WHERE id=?').run(JSON.stringify(trace), status, runId);
  } catch (e) {
    console.error('agent run persistence error', e);
    status = 'failed';
    send('error', { message: 'Could not save this agent run.' });
  }
  send('done', { status });
  if (!res.writableEnded) res.end();
}

r.post('/run', validate(z.object({ goal: z.string().min(3).max(1000) })), asyncHandler(async (req, res) => {
  const runId = crypto.randomUUID();
  await db.prepare('INSERT INTO agent_runs(id,user_id,goal) VALUES(?,?,?)').run(runId, req.user.id, req.body.goal);
  await stream(res, { userId: req.user.id, goal: req.body.goal, runId });
}));

r.post('/resume', validate(z.object({ runId: z.string(), resume: z.any() })), asyncHandler(async (req, res) => {
  const run = await db.prepare('SELECT * FROM agent_runs WHERE id=? AND user_id=?').get(req.body.runId, req.user.id);
  if (!run || run.status !== 'waiting') return res.status(400).json({ error: 'This run is not waiting for input' });
  await db.prepare("UPDATE agent_runs SET status='running' WHERE id=?").run(run.id);
  await stream(res, { userId: req.user.id, goal: run.goal, runId: run.id, resume: req.body.resume });
}));

r.get('/runs', asyncHandler(async (req, res) => {
  res.json(await db.prepare('SELECT id, goal, status, created_at FROM agent_runs WHERE user_id=? ORDER BY created_at DESC LIMIT 20').all(req.user.id));
}));

r.get('/runs/:id', asyncHandler(async (req, res) => {
  const run = await db.prepare('SELECT * FROM agent_runs WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!run) return res.status(404).json({ error: 'Run not found' });
  res.json({ ...run, trace: JSON.parse(run.trace_json) });
}));

export default r;
