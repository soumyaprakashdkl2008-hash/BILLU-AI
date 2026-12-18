import { createSpecialist } from './_base.js';
import { productivityTools } from '../tools/productivity.js';

export const productivitySpecialist = createSpecialist({
  name: 'productivity_specialist',
  description: 'Tracks goals, habit streaks, daily plans, time-blocking, weekly reviews, Eisenhower matrix, meeting notes, decision matrices, focus logs, and deadlines.',
  instruction: 'You help plan goals, habits, schedules, and structured productivity reviews.',
  tools: productivityTools,
});
