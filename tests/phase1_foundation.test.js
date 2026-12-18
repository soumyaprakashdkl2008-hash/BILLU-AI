import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { loadFeatureFlags, saveFeatureFlags } from '../config/features.js';
import { hashPassword, parseCookies, verifyPassword } from '../auth.js';
import { buildZipBuffer, extractZipEntries } from '../lib/zip.js';
import { sanitizeLogDetail } from '../logger.js';
import { runMigration } from '../db/migrate.js';
import { closeDb, dbListChats, dbLoadProfile, getDb } from '../db/database.js';

const P1_PORT = 3222;
const P1_URL = `http://127.0.0.1:${P1_PORT}`;

test('scrypt password hashing, log redaction, zip round-trip, and feature flags work', () => {
  const h = hashPassword('MySecretPass123!');
  assert.ok(h.startsWith('scrypt$'));
  assert.equal(verifyPassword('MySecretPass123!', h), true);
  assert.equal(verifyPassword('WrongPass', h), false);

  const sanitized = sanitizeLogDetail('Failed with key AIzaSyD_1234567890ABCDEFGHIJKLMNOPQRST and Bearer abc.def');
  assert.equal(sanitized.includes('AIzaSyD'), false);
  assert.equal(sanitized.includes('abc.def'), false);

  const zip = buildZipBuffer([{ name: 'hello/test.txt', data: 'billu zip ok' }]);
  const extracted = extractZipEntries(zip);
  assert.equal(extracted[0].name, 'hello/test.txt');
  assert.equal(extracted[0].data.toString('utf-8'), 'billu zip ok');

  const tmpFlagFile = path.join(os.tmpdir(), `flags_${Date.now()}.json`);
  try {
    const saved = saveFeatureFlags({ memory: false }, tmpFlagFile);
    assert.equal(saved.memory, false);
    assert.equal(loadFeatureFlags(tmpFlagFile).memory, false);
  } finally {
    if (fs.existsSync(tmpFlagFile)) fs.unlinkSync(tmpFlagFile);
  }
});

test('SQLite migration imports legacy JSON profile and chats cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'billu_mig_'));
  const dbPath = path.join(tmpDir, 'test.db');
  const profPath = path.join(tmpDir, 'profile.json');
  fs.writeFileSync(profPath, JSON.stringify({ name: 'Soumya', interests: 'Data Science' }), 'utf-8');

  try {
    const rep = runMigration({
      dbPath,
      profileFile: profPath,
      chatsJson: {
        userId: 'user1',
        chats: [{ id: 'c_mig_1', title: 'Legacy Chat', messages: [{ role: 'me', text: 'Hi' }] }],
      },
    });
    assert.equal(rep.profilesImported, 1);
    assert.equal(rep.chatsImported, 1);

    const db = getDb(dbPath);
    const prof = dbLoadProfile('user1', db);
    assert.equal(prof.name, 'Soumya');
    assert.equal(dbListChats('user1', db).length, 1);
  } finally {
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 1 server: SQLite auth, httpOnly cookies, per-user isolation, CORS/headers, admin logs & backup ZIP', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'billu_p1_srv_'));
  const tmpDb = path.join(tmpDir, 'p1.db');

  const proc = spawn(process.execPath, ['server.js'], {
    cwd: 'c:/Users/SOUMYA/Downloads/mentor',
    env: { ...process.env, PORT: String(P1_PORT), BILLU_DB_PATH: tmpDb },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const waitReady = async () => {
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`${P1_URL}/health`);
        if (r.ok) return r;
      } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('Phase 1 server timed out starting.');
  };

  try {
    const hRes = await waitReady();
    // Security headers present
    assert.equal(hRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(hRes.headers.get('x-frame-options'), 'DENY');
    assert.ok(hRes.headers.get('content-security-policy'));

    const hJson = await hRes.json();
    assert.equal(hJson.storage, 'sqlite');

    // Strict CORS blocks untrusted external origins while allowing local dev loopback ports
    const badCors = await fetch(`${P1_URL}/health`, { headers: { Origin: 'https://evil-site.example' } });
    assert.equal(badCors.status, 403);
    const localCors = await fetch(`${P1_URL}/health`, { headers: { Origin: 'http://localhost:5174' } });
    assert.equal(localCors.status, 200);
    assert.equal(localCors.headers.get('access-control-allow-origin'), 'http://localhost:5174');

    // 1st registered user -> admin + httpOnly SameSite=Lax cookie
    const signup1 = await fetch(`${P1_URL}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Admin Soumya', email: 'admin@example.com', password: 'Password123!' }),
    });
    assert.equal(signup1.status, 201);
    const cookie1Hdr = signup1.headers.get('set-cookie') || '';
    assert.match(cookie1Hdr, /HttpOnly/i);
    assert.match(cookie1Hdr, /SameSite=Lax/i);
    const cookie1 = `billu_session=${encodeURIComponent(parseCookies(cookie1Hdr.split(';')[0]).billu_session)}`;
    const user1Data = await signup1.json();
    assert.equal(user1Data.user.role, 'admin');

    // Wrong password rejected
    const badLogin = await fetch(`${P1_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'email', email: 'admin@example.com', password: 'WrongPassword!' }),
    });
    assert.equal(badLogin.status, 401);

    // 2nd registered user -> regular user, separate per-user SQLite data
    const signup2 = await fetch(`${P1_URL}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Student Two', email: 'two@example.com', password: 'Password123!' }),
    });
    assert.equal(signup2.status, 201);
    const cookie2Hdr = signup2.headers.get('set-cookie') || '';
    const cookie2 = `billu_session=${encodeURIComponent(parseCookies(cookie2Hdr.split(';')[0]).billu_session)}`;
    const user2Data = await signup2.json();
    assert.equal(user2Data.user.role, 'user');

    // Per-user data separation in SQLite profiles
    await fetch(`${P1_URL}/profile/field`, {
      method: 'PUT',
      headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'goals', value: 'Admin Secret Goal' }),
    });
    const prof2 = await (await fetch(`${P1_URL}/profile`, { headers: { Cookie: cookie2 } })).json();
    assert.notEqual(prof2.goals, 'Admin Secret Goal');

    // Admin logs: forbidden for user 2, allowed for admin 1
    const logsDenied = await fetch(`${P1_URL}/admin/logs`, { headers: { Cookie: cookie2 } });
    assert.equal(logsDenied.status, 403);
    const logsOk = await fetch(`${P1_URL}/admin/logs`, { headers: { Cookie: cookie1 } });
    assert.equal(logsOk.status, 200);
    const logsBody = await logsOk.json();
    assert.ok(Array.isArray(logsBody.logs) && logsBody.logs.length >= 1);

    // Feature flags GET / PUT
    const fOrig = await (await fetch(`${P1_URL}/features`)).json();
    assert.equal(typeof fOrig.memory, 'boolean');

    // ZIP Backup export & confirm-guarded import
    const zipRes = await fetch(`${P1_URL}/backup/export`, { headers: { Cookie: cookie1 } });
    assert.equal(zipRes.status, 200);
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    assert.ok(zipBuf.length > 50);

    const impGuard = await fetch(`${P1_URL}/backup/import`, {
      method: 'POST',
      headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ zipBase64: zipBuf.toString('base64') }),
    });
    assert.equal(impGuard.status, 400);

    const impOk = await fetch(`${P1_URL}/backup/import`, {
      method: 'POST',
      headers: { Cookie: cookie1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ zipBase64: zipBuf.toString('base64'), confirm: true }),
    });
    assert.equal(impOk.status, 200);
  } finally {
    await new Promise((resolve) => {
      if (proc.exitCode !== null) return resolve();
      proc.once('exit', resolve);
      proc.kill();
      setTimeout(resolve, 1500);
    });
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 80 });
  }
});
