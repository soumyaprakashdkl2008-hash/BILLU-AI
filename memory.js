import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

// In-memory cache keyed by resolved file path so repeated reads stay fast.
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

  // Migrate legacy spaced/singular keys into the structured camelCase fields.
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

/** Map a userId to its JSON file path (keeping user1/local-user in profile.json). */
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

/** Load a user's profile safely, recovering cleanly if the file is missing or corrupt. */
export function loadProfile(userId = 'user1', options = {}) {
  const filePath = options.filePath || getProfilePath(userId, options.baseDir);
  if (!options.bypassCache && profileCacheMap.has(filePath)) {
    return profileCacheMap.get(filePath);
  }

  let data = createEmptyProfile();
  if (fs.existsSync(filePath)) {
    try {
      const rawText = fs.readFileSync(filePath, 'utf-8');
      if (rawText.trim()) {
        data = normalizeProfile(JSON.parse(rawText));
      }
    } catch (err) {
      // If profile.json has invalid JSON, fall back safely instead of crashing.
      console.warn(`Warning: could not parse ${path.basename(filePath)} (${err.message}); using empty profile.`);
      data = createEmptyProfile();
    }
  }

  if (!options.bypassCache) {
    profileCacheMap.set(filePath, data);
  }
  return data;
}

/** Save a user's structured profile atomically using a temporary file and rename. */
export function saveProfile(userId, profile, options = {}) {
  const filePath = options.filePath || getProfilePath(userId, options.baseDir);
  const cleanProfile = normalizeProfile(profile);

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
