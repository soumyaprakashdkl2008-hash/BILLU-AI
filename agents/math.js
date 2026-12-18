import { createSpecialist } from './_base.js';
import { mathTools } from '../tools/math.js';

export const mathSpecialist = createSpecialist({
  name: 'math_specialist',
  description: 'Computes arithmetic expressions, percentages, ratios, statistics, primes, GCD/LCM, roots, bases, and quadratics.',
  instruction: 'You solve math, algebra, statistics, and number conversions accurately with the Math tools.',
  tools: mathTools,
});
