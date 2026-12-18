import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbLoadProfile, dbSaveProfile } from './db/database.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PROFILE_FILE = path.join(__dirname, 'profile.json');
const PROFILES_DIR = path.join(__dirname, 'profiles');

// Standard structured fields we keep in every user's profile.
export const PROFILE_FIELDS = [
  'name',
  'interests',
  'goals',
  'learningStyle',
  'language',
  'currentProjects',
];

const profileCacheMap = new Map();
let writeQueue = Promise.resolve();

/** Create an empty structured profile object with all standard fields. */
export function createEmptyProfile() {
  return {
    name: '',
    interests: '',
    goals: '',
    learningStyle: '',
    language: '',
    currentProjects: '',
  };
}

/** Normalize raw JSON data into our structured profile shape (keeping extra fields safely). */
export function normalizeProfile(raw) {
  const base = createEmptyProfile();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }

  const normalized = { ...base, ...raw };

  if (typeof raw['learning style'] === 'string' && !normalized.learningStyle) {
    normalized.learningStyle = raw['learning style'];
  }
  delete normalized['learning style'];

  if (typeof raw.goal === 'string' && !normalized.goals) {
    normalized.goals = raw.goal;
  }
  delete normalized.goal;

  return normalized;
}

/** Map a userId to its legacy JSON file path (used for migration and isolated file tests). */
export function getProfilePath(userId = 'user1', baseDir = __dirname) {
  if (!userId || userId === 'user1' || userId === 'local-user') {
    return baseDir === __dirname ? DEFAULT_PROFILE_FILE : path.join(baseDir, 'profile.json');
  }
  const safeId = String(userId).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'user1';
  const dir = baseDir === __dirname ? PROFILES_DIR : path.join(baseDir, 'profiles');
  return path.join(dir, `${safeId}.json`);
}

/** Clear the in-memory profile cache (useful in tests or after manual file edits). */
export function clearProfileCache() {
  profileCacheMap.clear();
}

function readJsonProfileSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const rawText = fs.readFileSync(filePath, 'utf-8');
    if (rawText.trim()) return normalizeProfile(JSON.parse(rawText));
  } catch (err) {
    console.warn(`Warning: could not parse ${path.basename(filePath)} (${err.message}); using empty profile.`);
  }
  return createEmptyProfile();
}

/** Load a user's profile from SQLite (or filePath when explicitly passed for tests). */
export function loadProfile(userId = 'user1', options = {}) {
  const customFileMode = Boolean(options.filePath || options.baseDir);
  const filePath = options.filePath || getProfilePath(userId, options.baseDir);

  if (!customFileMode) {
    const fromDb = dbLoadProfile(userId);
    if (fromDb) return normalizeProfile(fromDb);

    // One-time seamless import from legacy JSON file if present
    const legacy = readJsonProfileSafe(filePath) || createEmptyProfile();
    dbSaveProfile(userId, legacy);
    return legacy;
  }

  if (!options.bypassCache && profileCacheMap.has(filePath)) {
    return profileCacheMap.get(filePath);
  }
  const data = readJsonProfileSafe(filePath) || createEmptyProfile();
  if (!options.bypassCache) profileCacheMap.set(filePath, data);
  return data;
}

/** Save a user's structured profile to SQLite (and filePath when explicitly passed). */
export function saveProfile(userId, profile, options = {}) {
  const customFileMode = Boolean(options.filePath || options.baseDir);
  const cleanProfile = normalizeProfile(profile);

  if (!customFileMode) {
    const saved = dbSaveProfile(userId, cleanProfile);
    return Promise.resolve(saved);
  }

  const filePath = options.filePath || getProfilePath(userId, options.baseDir);
  if (!options.bypassCache) {
    profileCacheMap.set(filePath, cleanProfile);
  }

  const tmpFile = `${filePath}.tmp`;
  writeQueue = writeQueue.then(async () => {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(tmpFile, JSON.stringify(cleanProfile, null, 2), 'utf-8');
    await fs.promises.rename(tmpFile, filePath);
  });
  return writeQueue.then(() => cleanProfile);
}

/** Update a single field in the user's profile and return the updated profile. */
export async function updateProfileField(userId, key, value, options = {}) {
  const current = { ...loadProfile(userId, options) };
  const mappedKey = key === 'learning style' ? 'learningStyle' : key === 'goal' ? 'goals' : key;
  current[mappedKey] = String(value).trim();
  await saveProfile(userId, current, options);
  return { key: mappedKey, value: current[mappedKey], profile: current };
}

/** Delete or clear a field in the user's profile (standard fields reset to ''). */
export async function deleteProfileField(userId, key, options = {}) {
  const current = { ...loadProfile(userId, options) };
  const mappedKey = key === 'learning style' ? 'learningStyle' : key === 'goal' ? 'goals' : key;
  const hasKey = Object.prototype.hasOwnProperty.call(current, mappedKey);
  const hadValue = hasKey && Boolean(String(current[mappedKey] ?? '').trim());

  if (PROFILE_FIELDS.includes(mappedKey)) {
    current[mappedKey] = '';
  } else {
    delete current[mappedKey];
  }

  if (hadValue || (hasKey && !PROFILE_FIELDS.includes(mappedKey))) {
    await saveProfile(userId, current, options);
    return { deleted: true, key: mappedKey, profile: current };
  }
  return { deleted: false, key: mappedKey, profile: current };
}
