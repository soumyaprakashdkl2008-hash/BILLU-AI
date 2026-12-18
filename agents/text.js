import { createSpecialist } from './_base.js';
import { textTools } from '../tools/text.js';

export const textSpecialist = createSpecialist({
  name: 'text_specialist',
  description: 'Counts words/sentences, formats case/slugs/bullets, cleans spaces, checks palindromes/readability, extracts emails/URLs/numbers, and diffs text.',
  instruction: 'You process, analyze, extract from, and format text using the Text Utilities tools.',
  tools: textTools,
});
