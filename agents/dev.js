import { createSpecialist } from './_base.js';
import { devTools } from '../tools/dev.js';

export const devSpecialist = createSpecialist({
  name: 'dev_specialist',
  description: 'Provides developer utilities: JSON prettify, regex testing, Base64/URL encode-decode, SHA-256 hash, UUID, timestamps, colors, cron, diffs, passwords, semver, HTTP codes.',
  instruction: 'You run developer formatting, encoding, hashing, regex, and inspection utilities accurately.',
  tools: devTools,
});
