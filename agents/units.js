import { createSpecialist } from './_base.js';
import { unitTools } from '../tools/units.js';

export const unitsSpecialist = createSpecialist({
  name: 'units_specialist',
  description: 'Performs offline unit conversions across length, weight, temperature, volume, speed, area, data, time, energy, and cooking.',
  instruction: 'You convert physical, digital, and kitchen measurement units accurately offline.',
  tools: unitTools,
});
