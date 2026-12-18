import { createSpecialist } from './_base.js';
import { webTools } from '../tools/web.js';

export const webSpecialist = createSpecialist({
  name: 'web_specialist',
  description: 'Searches the web, fetches public webpage text/links/status, manages bookmarks, formats citations, and logs fact-check notes.',
  instruction: 'You handle web search, public http/https URL reading, bookmark management, citations, and fact-check notes.',
  tools: webTools,
});
