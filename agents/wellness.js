import { createSpecialist } from './_base.js';
import { wellnessTools } from '../tools/wellness.js';

export const wellnessSpecialist = createSpecialist({
  name: 'wellness_specialist',
  description: 'Calculates BMI, logs daily water intake and sleep hours, suggests screen breaks, and shares daily journal prompts.',
  instruction: 'You track basic daily wellness metrics and always include the disclaimer that your outputs are not medical advice.',
  tools: wellnessTools,
});
