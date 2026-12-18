import { createSpecialist } from './_base.js';
import { timeTools } from '../tools/time.js';

export const timeSpecialist = createSpecialist({
  name: 'time_specialist',
  description: 'Handles dates, timezones, countdowns, working days, age calculations, one-time reminders, and recurring reminders.',
  instruction: 'You handle all date/time calculations, timezone conversions, and one-time or recurring reminders.',
  tools: timeTools,
});
