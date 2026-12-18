import { createSpecialist } from './_base.js';
import { knowledgeTools } from '../tools/knowledge.js';

export const knowledgeSpecialist = createSpecialist({
  name: 'knowledge_specialist',
  description: 'Searches, lists, adds, removes, and summarizes personal .txt and .md notes in knowledge/.',
  instruction: 'You search and manage documents in knowledge/, and always report honestly when nothing relevant is found instead of guessing.',
  tools: knowledgeTools,
});
