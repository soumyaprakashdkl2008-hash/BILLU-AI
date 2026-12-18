import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { runWithRequestOptions } from '../requestContext.js';
import { applyRequestModelSettings, enforcePrivacySettings } from '../agents/_base.js';
import { DEFAULT_KNOWLEDGE_DIR } from '../knowledge.js';
import { clearProfileCache, getProfilePath } from '../memory.js';

const TEST_PORT = 3209;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

test('requestContext hooks apply model, temperature, and privacy guards cleanly', async () => {
  await runWithRequestOptions(
    { model: 'gemini-2.5-flash', temperature: 0.2, rememberMemory: false, useNotes: false },
    async () => {
      const req = { model: 'default', config: {} };
      applyRequestModelSettings({ request: req });
      assert.equal(req.model, 'gemini-2.5-flash');
      assert.equal(req.config.temperature, 0.2);

      const memBlocked = enforcePrivacySettings({ tool: { name: 'save_user_info' } });
      assert.equal(memBlocked.status, 'disabled');

      const noteBlocked = enforcePrivacySettings({ tool: { name: 'search_knowledge_base' } });
      assert.equal(noteBlocked.status, 'disabled');

      const mathAllowed = enforcePrivacySettings({ tool: { name: 'calculate_expression' } });
      assert.equal(mathAllowed, undefined);
    }
  );
});

test('Server endpoints: /health, /models, /readme, /profile CRUD, /knowledge CRUD, /auth/display-name', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'billu_api_srv_'));
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: 'c:/Users/SOUMYA/Downloads/mentor',
    env: { ...process.env, PORT: String(TEST_PORT), BILLU_DB_PATH: path.join(tmpDir, 'api.db') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const waitServer = async () => {
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`${BASE_URL}/health`);
        if (r.ok) return r;
      } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('Test server timed out starting.');
  };

  const testUser = `api_test_${Date.now()}`;
  const profPath = getProfilePath(testUser);
  const noteName1 = `_api_test_${Date.now()}.md`;
  const noteName2 = `_api_test_ren_${Date.now()}.md`;

  try {
    await waitServer();

    const health = await (await fetch(`${BASE_URL}/health`)).json();
    assert.equal(health.ok, true);
    assert.ok(health.version);
    assert.ok(health.model);

    const models = await (await fetch(`${BASE_URL}/models`)).json();
    assert.ok(Array.isArray(models.models) && models.models.length >= 1);

    const readmeRes = await fetch(`${BASE_URL}/readme`);
    assert.equal(readmeRes.status, 200);
    assert.match(await readmeRes.text(), /BILLU AI/);

    // Auth email signup & display name update
    const loginData = await (
      await fetch(`${BASE_URL}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Tester', email: `${testUser}@example.com`, password: 'TestPassword123!' }),
      })
    ).json();
    assert.ok(loginData.token);
    const authHdr = { Authorization: `Bearer ${loginData.token}`, 'Content-Type': 'application/json' };

    const dispRes = await (
      await fetch(`${BASE_URL}/auth/display-name`, {
        method: 'POST',
        headers: authHdr,
        body: JSON.stringify({ name: 'Soumya Pro' }),
      })
    ).json();
    assert.equal(dispRes.ok, true);
    assert.equal(dispRes.user.name, 'Soumya Pro');

    // Memory CRUD + confirm guards
    const putField = await (
      await fetch(`${BASE_URL}/profile/field`, {
        method: 'PUT',
        headers: authHdr,
        body: JSON.stringify({ key: 'goals', value: 'Build 3D AI' }),
      })
    ).json();
    assert.equal(putField.profile.goals, 'Build 3D AI');

    const delGuard = await fetch(`${BASE_URL}/profile/field/goals`, { method: 'DELETE', headers: authHdr });
    assert.equal(delGuard.status, 400);

    const delOk = await fetch(`${BASE_URL}/profile/field/goals?confirm=true`, { method: 'DELETE', headers: authHdr });
    assert.equal(delOk.status, 200);

    const clrGuard = await fetch(`${BASE_URL}/profile/clear`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({}),
    });
    assert.equal(clrGuard.status, 400);

    const clrOk = await fetch(`${BASE_URL}/profile/clear`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(clrOk.status, 200);

    // Cleanup user profile created by email login
    const loggedProfilePath = getProfilePath(loginData.user.userId);
    if (fs.existsSync(loggedProfilePath)) fs.unlinkSync(loggedProfilePath);

    // Knowledge Notes CRUD + confirm guards + extension check
    const badUp = await fetch(`${BASE_URL}/knowledge/upload`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ filename: 'evil.exe', content: 'nope' }),
    });
    assert.equal(badUp.status, 400);

    const upOk = await (
      await fetch(`${BASE_URL}/knowledge/upload`, {
        method: 'POST',
        headers: authHdr,
        body: JSON.stringify({ filename: noteName1, content: '# Regression\nSimple notes' }),
      })
    ).json();
    assert.equal(upOk.ok, true);

    const kList = await (await fetch(`${BASE_URL}/knowledge`)).json();
    const entry = kList.details.find((d) => d.name === noteName1);
    assert.ok(entry && entry.sizeBytes > 0 && entry.modifiedAt);

    const prev = await (await fetch(`${BASE_URL}/knowledge/file?name=${encodeURIComponent(noteName1)}`)).json();
    assert.match(prev.content, /Simple notes/);

    const renOk = await (
      await fetch(`${BASE_URL}/knowledge/rename`, {
        method: 'POST',
        headers: authHdr,
        body: JSON.stringify({ oldName: noteName1, newName: noteName2 }),
      })
    ).json();
    assert.equal(renOk.newName, noteName2);

    const delNoteGuard = await fetch(`${BASE_URL}/knowledge/file`, {
      method: 'DELETE',
      headers: authHdr,
      body: JSON.stringify({ name: noteName2 }),
    });
    assert.equal(delNoteGuard.status, 400);

    const delNoteOk = await fetch(`${BASE_URL}/knowledge/file`, {
      method: 'DELETE',
      headers: authHdr,
      body: JSON.stringify({ name: noteName2, confirm: true }),
    });
    assert.equal(delNoteOk.status, 200);
  } finally {
    await new Promise((resolve) => {
      if (proc.exitCode !== null) return resolve();
      proc.once('exit', resolve);
      proc.kill();
      setTimeout(resolve, 1000);
    });
    clearProfileCache();
    [profPath, path.join(DEFAULT_KNOWLEDGE_DIR, noteName1), path.join(DEFAULT_KNOWLEDGE_DIR, noteName2)].forEach((p) => {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    });
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 80 });
  }
});
