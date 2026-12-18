import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { getPlanetById } from '../config/planets.js';
import { closeDb, dbDeleteUniverseItem, dbListUniverseItems, dbUpsertUniverseItem, getDb } from '../db/database.js';
import { getRequestOptions, runWithRequestOptions } from '../requestContext.js';
import { computeDaysUntilExam, scheduleNextFlashcardReview } from '../public/js/workspaces/earthLogic.js';
import workspaceRoutes from '../routes/workspaceRoutes.js';

test('Master Universe planet roles map Saturn to AI Memory Center and Venus to Personal Intelligence', () => {
  assert.match(getPlanetById('mercury').functionTitle, /Quick Intelligence/i);
  assert.match(getPlanetById('venus').functionTitle, /Personal Intelligence/i);
  assert.match(getPlanetById('earth').functionTitle, /Study Intelligence/i);
  assert.match(getPlanetById('mars').functionTitle, /Project & Coding/i);
  assert.match(getPlanetById('jupiter').functionTitle, /Knowledge & Research/i);
  assert.match(getPlanetById('saturn').functionTitle, /AI Memory Center/i);
  assert.match(getPlanetById('neptune').functionTitle, /Creative Intelligence/i);
  assert.equal(getPlanetById('uranus').hasWorkspace, false);
});

test('requestContext carries planetId, behaviorTone, and explanationLevel per async request', async () => {
  const seen = await runWithRequestOptions(
    { planetId: 'mars', behaviorTone: 'concise', explanationLevel: 'deep' },
    async () => getRequestOptions()
  );
  assert.equal(seen.planetId, 'mars');
  assert.equal(seen.behaviorTone, 'concise');
  assert.equal(seen.explanationLevel, 'deep');
});

test('Earth spaced-repetition scheduler & exam countdown compute deterministic results', () => {
  const now = new Date(2026, 11, 18, 10, 0, 0);
  assert.equal(computeDaysUntilExam('2026-12-28', now), 10);
  assert.equal(computeDaysUntilExam('bad-date', now), null);

  const easyCard = scheduleNextFlashcardReview({ box: 1 }, 'easy', now);
  assert.equal(easyCard.box, 3);
  const resetCard = scheduleNextFlashcardReview({ box: 4 }, 'again', now);
  assert.equal(resetCard.box, 1);
});

test('Universe SQLite CRUD & /universe endpoints work with confirmation guards and isolated DB', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'billu-universe-'));
  const dbPath = path.join(tmpDir, 'test.db');
  closeDb();
  getDb(dbPath);

  const created = dbUpsertUniverseItem('u_test', {
    kind: 'mars_project',
    title: 'Solar Portfolio',
    data: { status: 'active' },
  });
  assert.equal(created.title, 'Solar Portfolio');
  assert.equal(dbListUniverseItems('u_test', 'mars_project').length, 1);
  assert.equal(dbListUniverseItems('other_user', 'mars_project').length, 0);
  assert.equal(dbDeleteUniverseItem('u_test', created.id), true);

  const app = express();
  app.use(express.json());
  app.use(workspaceRoutes);
  const srv = app.listen(0);
  try {
    const port = srv.address().port;
    const base = `http://127.0.0.1:${port}`;

    const postRes = await fetch(`${base}/universe/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'neptune_idea', title: 'Orbital Flashcards', data: { pinned: true } }),
    });
    assert.equal(postRes.status, 201);
    const postJson = await postRes.json();

    const unconfirmedDel = await fetch(`${base}/universe/items/${encodeURIComponent(postJson.item.id)}`, { method: 'DELETE' });
    assert.equal(unconfirmedDel.status, 400);

    const confirmedDel = await fetch(`${base}/universe/items/${encodeURIComponent(postJson.item.id)}?confirm=true`, { method: 'DELETE' });
    assert.equal(confirmedDel.status, 200);

    const overviewRes = await fetch(`${base}/universe/overview`);
    assert.equal(overviewRes.status, 200);
    const ov = await overviewRes.json();
    assert.equal(ov.activeWorkspaces, 7);

    const resSearch = await fetch(`${base}/universe/research`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'data', includeWeb: false }),
    });
    assert.equal(resSearch.status, 200);
    const resData = await resSearch.json();
    assert.equal(resData.webStatus, 'disabled');
    assert.ok(Array.isArray(resData.noteSources));

    const shareRes = await fetch(`${base}/share/info`);
    assert.equal(shareRes.status, 200);
    const shareData = await shareRes.json();
    assert.match(shareData.localUrl, /^http:\/\/localhost:\d+$/);
    assert.ok(Array.isArray(shareData.lanUrls));
  } finally {
    srv.close();
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
