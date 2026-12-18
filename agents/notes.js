import { createSpecialist } from './_base.js';
import { notesTools } from '../tools/notes.js';

export const notesSpecialist = createSpecialist({
  name: 'notes_specialist',
  description: 'Manages personal quick notes, tags, to-do tasks, priorities, due dates, and daily task summaries.',
  instruction: 'You manage the user’s saved notes and to-do tasks accurately using the Notes & To-Do tools.',
  tools: notesTools,
});
