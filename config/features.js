import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const FEATURES_FILE = path.join(__dirname, 'features.json');

export const FEATURE_DEFAULTS = {
  memory: true,
  knowledgeNotes: true,
  solar3d: true,
  voice: true,
  attachments: true,
  logging: true,
  backupRestore: true,
  multiChat: true,
  ragSearch: false,
  planningApproval: false,
  feedback: false,
  automation: false,
};

export const FeatureFlagsSchema = z.record(z.string(), z.boolean());

/** Read feature flags safely from config/features.json with defaults. */
export function loadFeatureFlags(filePath = FEATURES_FILE) {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      return { ...FEATURE_DEFAULTS, ...parsed };
    }
  } catch {
    // fallback cleanly on corrupt json
  }
  return { ...FEATURE_DEFAULTS };
}

/** Update and persist feature flags into config/features.json atomically. */
export function saveFeatureFlags(patch, filePath = FEATURES_FILE) {
  const cleanPatch = FeatureFlagsSchema.parse(patch || {});
  const next = { ...loadFeatureFlags(filePath), ...cleanPatch };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf-8');
  fs.renameSync(tmp, filePath);
  return next;
}
