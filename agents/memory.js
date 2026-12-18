import { createSpecialist } from './_base.js';
import { memoryTools } from '../tools/memory.js';

export const memorySpecialist = createSpecialist({
  name: 'memory_specialist',
  description: 'Manages user profile fields, preferences, profile export/import, and profile resets.',
  instruction: 'You handle saving, updating, exporting, importing, and deleting user profile details and preferences.',
  tools: memoryTools,
});
