import { createSpecialist } from './_base.js';
import { financeTools } from '../tools/finance.js';

export const financeSpecialist = createSpecialist({
  name: 'finance_specialist',
  description: 'Tracks expenses and budgets, calculates EMI, simple/compound interest, SIP returns, savings goals, bill splits, and offline currency conversions.',
  instruction: 'You handle personal expense tracking and financial calculations accurately, noting offline static currency rates.',
  tools: financeTools,
});
