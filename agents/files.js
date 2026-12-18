import { createSpecialist } from './_base.js';
import { fileTools } from '../tools/files.js';

export const filesSpecialist = createSpecialist({
  name: 'files_specialist',
  description: 'Manages files and folders strictly inside workspace/: read, write, append, rename, copy, delete, search, CSV preview, JSON read, and zip.',
  instruction: 'You operate strictly inside the sandboxed workspace/ folder using relative paths only.',
  tools: fileTools,
});
