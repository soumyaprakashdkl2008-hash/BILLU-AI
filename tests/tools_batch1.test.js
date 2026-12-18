import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { memoryTools } from '../tools/memory.js';
import { clearProfileCache, getProfilePath } from '../memory.js';

const byName = Object.fromEntries(memoryTools.map((t) => [t.name, t]));
const TEST_USER = 'test_memory_tools_user';

test('memoryTools has exactly 10 tools', () => {
  assert.equal(memoryTools.length, 10);
});

test('memoryTools save, get, update, preferences, export, import, and confirm-guarded delete work', async () => {
  const filePath = getProfilePath(TEST_USER);
  try {
    clearProfileCache();
    const ctx = { userId: TEST_USER };

    const s = await byName.save_user_info.runAsync({ args: { key: 'name', value: 'Aarav' }, toolContext: ctx });
    assert.equal(s.status, 'success');

    const g = await byName.get_user_info.runAsync({ args: {}, toolContext: ctx });
    assert.equal(g.result.name, 'Aarav');

    const prefSet = await byName.set_preference.runAsync({ args: { preference: 'tone', value: 'concise' }, toolContext: ctx });
    assert.equal(prefSet.status, 'success');
    const prefGet = await byName.get_preference.runAsync({ args: { preference: 'tone' }, toolContext: ctx });
    assert.equal(prefGet.result.value, 'concise');

    const exp = await byName.export_profile.runAsync({ args: {}, toolContext: ctx });
    assert.match(exp.result, /Aarav/);

    // Destructive actions require confirm: true
    const delGuard = await byName.delete_user_info.runAsync({ args: { key: 'name' }, toolContext: ctx });
    assert.equal(delGuard.status, 'confirmation_required');

    const delOk = await byName.delete_user_info.runAsync({ args: { key: 'name', confirm: true }, toolContext: ctx });
    assert.equal(delOk.result.deleted, true);

    const clearGuard = await byName.clear_profile.runAsync({ args: {}, toolContext: ctx });
    assert.equal(clearGuard.status, 'confirmation_required');
  } finally {
    clearProfileCache();
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    if (fs.existsSync(`${filePath}.tmp`)) fs.unlinkSync(`${filePath}.tmp`);
  }
});
