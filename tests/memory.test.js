import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  clearProfileCache,
  createEmptyProfile,
  deleteProfileField,
  loadProfile,
  saveProfile,
  updateProfileField,
} from '../memory.js';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'billu-mem-'));
}

test('loadProfile returns empty structured fields when file is missing', () => {
  const dir = makeTempDir();
  try {
    clearProfileCache();
    const profile = loadProfile('user1', { baseDir: dir, bypassCache: true });
    assert.deepEqual(profile, createEmptyProfile());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loadProfile recovers safely when profile.json is corrupt JSON', () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(path.join(dir, 'profile.json'), '{not valid json!!!', 'utf-8');
    const profile = loadProfile('user1', { baseDir: dir, bypassCache: true });
    assert.deepEqual(profile, createEmptyProfile());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('saveProfile, updateProfileField, and deleteProfileField persist structured fields', async () => {
  const dir = makeTempDir();
  try {
    clearProfileCache();
    await saveProfile('user1', {
      name: 'Soumya',
      interests: 'data science',
      'learning style': 'simple explanations',
    }, { baseDir: dir, bypassCache: true });

    const loaded = loadProfile('user1', { baseDir: dir, bypassCache: true });
    assert.equal(loaded.name, 'Soumya');
    assert.equal(loaded.learningStyle, 'simple explanations');

    await updateProfileField('user1', 'currentProjects', 'BILLU AI', {
      baseDir: dir,
      bypassCache: true,
    });
    const afterUpdate = loadProfile('user1', { baseDir: dir, bypassCache: true });
    assert.equal(afterUpdate.currentProjects, 'BILLU AI');

    const delRes = await deleteProfileField('user1', 'currentProjects', {
      baseDir: dir,
      bypassCache: true,
    });
    assert.equal(delRes.deleted, true);
    const afterDelete = loadProfile('user1', { baseDir: dir, bypassCache: true });
    assert.equal(afterDelete.currentProjects, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
