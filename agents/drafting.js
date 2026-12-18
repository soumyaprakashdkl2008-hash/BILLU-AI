import { createSpecialist } from './_base.js';
import { draftingTools } from '../tools/drafting.js';

export const draftingSpecialist = createSpecialist({
  name: 'drafting_specialist',
  description: 'Drafts emails, formal/informal rewrites, meeting agendas, cover-letter outlines, and thank-you notes.',
  instruction: 'You help the user draft clean, well-structured emails, agendas, outlines, and thank-you notes.',
  tools: draftingTools,
});
