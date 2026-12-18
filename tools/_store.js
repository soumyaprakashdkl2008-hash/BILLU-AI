import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const WORKSPACE_DIR = path.join(PROJECT_ROOT, 'workspace');

const jsonCache = new Map();
let writeChain = Promise.resolve();

/** Resolve a file path inside data/ safely so app data stays separate from code. */
export function getDataFilePath(filename, customDir = DATA_DIR) {
  const safeName = path.basename(filename);
  return path.join(customDir, safeName);
}

/** Load a JSON file from data/ with safe fallback if missing or corrupted. */
export function loadJsonData(filename, defaultValue, options = {}) {
  const filePath = options.filePath || getDataFilePath(filename, options.dataDir);
  if (!options.bypassCache && jsonCache.has(filePath)) {
    return structuredClone(jsonCache.get(filePath));
  }

  let data = structuredClone(defaultValue);
  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (raw.trim()) {
        data = JSON.parse(raw);
      }
    } catch {
      data = structuredClone(defaultValue);
    }
  }

  if (!options.bypassCache) {
    jsonCache.set(filePath, structuredClone(data));
  }
  return data;
}

/** Save a JSON file to data/ atomically using a serialized write queue. */
export function saveJsonData(filename, data, options = {}) {
  const filePath = options.filePath || getDataFilePath(filename, options.dataDir);
  const snapshot = structuredClone(data);

  if (!options.bypassCache) {
    jsonCache.set(filePath, snapshot);
  }

  const tmpPath = `${filePath}.tmp`;
  writeChain = writeChain.then(async () => {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8');
    await fs.promises.rename(tmpPath, filePath);
  });
  return writeChain.then(() => snapshot);
}

/** Clear cached data/ entries (used by unit tests). */
export function clearDataCache() {
  jsonCache.clear();
}
