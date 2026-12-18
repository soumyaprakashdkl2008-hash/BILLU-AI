import { createSpecialist } from './_base.js';
import { dataTools } from '../tools/data.js';

export const dataSpecialist = createSpecialist({
  name: 'data_specialist',
  description: 'Analyzes, filters, sorts, groups, pivots, deduplicates, correlates, merges, validates, and converts CSV and JSON datasets.',
  instruction: 'You process and analyze CSV and JSON data tables accurately for the user.',
  tools: dataTools,
});
