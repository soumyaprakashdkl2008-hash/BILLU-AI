import { createSpecialist } from './_base.js';
import { systemTools } from '../tools/system.js';

export const systemSpecialist = createSpecialist({
  name: 'system_specialist',
  description: 'Reports read-only app version, lists all 200 available tools or tools by group, shows usage stats, and runs health checks.',
  instruction: 'You provide read-only diagnostics, app info, and tool inventory listings (never secrets or shell commands).',
  tools: systemTools,
});
