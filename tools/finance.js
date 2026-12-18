import crypto from 'node:crypto';
import { z } from 'zod';
import { createTool } from './_factory.js';
import { loadJsonData, saveJsonData } from './_store.js';

const GROUP = 'Finance';
const FILE = 'finance.json';
const RATES_FILE = 'currency_rates.json';
const DEFAULT_DATA = { expenses: [], monthlyBudget: 0 };
const DEFAULT_RATES = {
  note: 'Static editable rates relative to 1 USD (not live market rates). Edit data/currency_rates.json to update.',
  base: 'USD',
  rates: {
    USD: 1,
    INR: 85.0,
    EUR: 0.92,
    GBP: 0.79,
    JPY: 154.0,
    AUD: 1.54,
    CAD: 1.40,
  },
};

export const financeTools = [
  createTool(GROUP, {
    name: 'add_expense',
    description: 'Use when recording a personal expense with amount, category, and optional description.',
    parameters: z.object({
      amount: z.number().positive(),
      category: z.string().min(1).max(50),
      description: z.string().max(200).optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    execute: async ({ amount, category, description = '', date }) => {
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const item = {
        id: crypto.randomUUID().slice(0, 8),
        amount,
        category: category.trim().toLowerCase(),
        description: description.trim(),
        date: date || new Date().toISOString().slice(0, 10),
      };
      store.expenses.push(item);
      await saveJsonData(FILE, store);
      return { status: 'success', result: item };
    },
  }),

  createTool(GROUP, {
    name: 'list_expenses',
    description: 'Use when listing recorded expenses, optionally filtered by category or YYYY-MM month.',
    parameters: z.object({
      category: z.string().optional(),
      month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
    }),
    execute: ({ category, month }) => {
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const list = store.expenses.filter((e) => {
        if (category && e.category !== category.trim().toLowerCase()) return false;
        if (month && !e.date.startsWith(month)) return false;
        return true;
      });
      return { status: 'success', result: list };
    },
  }),

  createTool(GROUP, {
    name: 'expense_summary',
    description: 'Use when summarizing total spending broken down by category.',
    parameters: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
    execute: ({ month }) => {
      const store = loadJsonData(FILE, DEFAULT_DATA);
      const rows = month ? store.expenses.filter((e) => e.date.startsWith(month)) : store.expenses;
      const byCategory = {};
      let total = 0;
      for (const e of rows) {
        total += e.amount;
        byCategory[e.category] = Math.round(((byCategory[e.category] || 0) + e.amount) * 100) / 100;
      }
      return { status: 'success', result: { count: rows.length, total: Math.round(total * 100) / 100, byCategory } };
    },
  }),

  createTool(GROUP, {
    name: 'check_budget',
    description: 'Use when setting a monthly budget or comparing current spending against the budget.',
    parameters: z.object({
      monthlyBudget: z.number().positive().optional(),
      month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
    }),
    execute: async ({ monthlyBudget, month }) => {
      const store = loadJsonData(FILE, DEFAULT_DATA);
      if (monthlyBudget !== undefined) {
        store.monthlyBudget = monthlyBudget;
        await saveJsonData(FILE, store);
      }
      const targetMonth = month || new Date().toISOString().slice(0, 7);
      const spent = store.expenses
        .filter((e) => e.date.startsWith(targetMonth))
        .reduce((s, e) => s + e.amount, 0);
      const budget = store.monthlyBudget || 0;
      return {
        status: 'success',
        result: {
          month: targetMonth,
          budget,
          spent: Math.round(spent * 100) / 100,
          remaining: Math.round((budget - spent) * 100) / 100,
          overBudget: budget > 0 && spent > budget,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'calculate_emi',
    description: 'Use when calculating monthly loan EMI, total interest, and total repayment.',
    parameters: z.object({
      principal: z.number().positive(),
      annualRatePercent: z.number().min(0).max(100),
      months: z.number().int().positive().max(600),
    }),
    execute: ({ principal, annualRatePercent, months }) => {
      const r = annualRatePercent / 12 / 100;
      const emi = r === 0 ? principal / months : (principal * r * (1 + r) ** months) / ((1 + r) ** months - 1);
      const totalPayment = emi * months;
      return {
        status: 'success',
        result: {
          monthlyEmi: Math.round(emi * 100) / 100,
          totalPayment: Math.round(totalPayment * 100) / 100,
          totalInterest: Math.round((totalPayment - principal) * 100) / 100,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'calculate_interest',
    description: 'Use when calculating simple or compound interest on a principal amount.',
    parameters: z.object({
      mode: z.enum(['simple', 'compound']),
      principal: z.number().positive(),
      annualRatePercent: z.number().min(0).max(200),
      years: z.number().positive().max(100),
      compoundsPerYear: z.number().int().positive().max(365).optional(),
    }),
    execute: ({ mode, principal, annualRatePercent, years, compoundsPerYear = 1 }) => {
      const r = annualRatePercent / 100;
      const total =
        mode === 'simple'
          ? principal * (1 + r * years)
          : principal * (1 + r / compoundsPerYear) ** (compoundsPerYear * years);
      return {
        status: 'success',
        result: {
          mode,
          principal,
          interest: Math.round((total - principal) * 100) / 100,
          totalAmount: Math.round(total * 100) / 100,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'calculate_sip_return',
    description: 'Use when estimating Systematic Investment Plan (SIP) maturity value from monthly investments.',
    parameters: z.object({
      monthlyAmount: z.number().positive(),
      annualReturnPercent: z.number().min(0).max(100),
      years: z.number().positive().max(60),
    }),
    execute: ({ monthlyAmount, annualReturnPercent, years }) => {
      const n = Math.round(years * 12);
      const i = annualReturnPercent / 12 / 100;
      const futureValue = i === 0 ? monthlyAmount * n : monthlyAmount * (((1 + i) ** n - 1) / i) * (1 + i);
      const invested = monthlyAmount * n;
      return {
        status: 'success',
        result: {
          months: n,
          investedAmount: Math.round(invested * 100) / 100,
          estimatedReturn: Math.round((futureValue - invested) * 100) / 100,
          totalValue: Math.round(futureValue * 100) / 100,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'plan_savings_goal',
    description: 'Use when calculating how much to save monthly (or months needed) to reach a target savings goal.',
    parameters: z.object({
      targetAmount: z.number().positive(),
      currentSavings: z.number().min(0).optional(),
      months: z.number().int().positive().max(600),
    }),
    execute: ({ targetAmount, currentSavings = 0, months }) => {
      const remaining = Math.max(0, targetAmount - currentSavings);
      return {
        status: 'success',
        result: {
          remainingToSave: Math.round(remaining * 100) / 100,
          months,
          monthlyRequired: Math.round((remaining / months) * 100) / 100,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'split_bill',
    description: 'Use when splitting a bill evenly among people with optional tip percentage.',
    parameters: z.object({
      totalAmount: z.number().positive(),
      people: z.number().int().min(1).max(200),
      tipPercent: z.number().min(0).max(100).optional(),
    }),
    execute: ({ totalAmount, people, tipPercent = 0 }) => {
      const tipAmount = (totalAmount * tipPercent) / 100;
      const grandTotal = totalAmount + tipAmount;
      return {
        status: 'success',
        result: {
          tipAmount: Math.round(tipAmount * 100) / 100,
          grandTotal: Math.round(grandTotal * 100) / 100,
          perPerson: Math.round((grandTotal / people) * 100) / 100,
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'convert_currency_offline',
    description: 'Use when converting currencies offline using the editable static rates file in data/currency_rates.json (not live rates).',
    parameters: z.object({
      amount: z.number(),
      fromCurrency: z.string().min(3).max(5),
      toCurrency: z.string().min(3).max(5),
    }),
    execute: async ({ amount, fromCurrency, toCurrency }) => {
      const table = loadJsonData(RATES_FILE, DEFAULT_RATES);
      if (!table.rates) {
        await saveJsonData(RATES_FILE, DEFAULT_RATES);
      }
      const from = fromCurrency.trim().toUpperCase();
      const to = toCurrency.trim().toUpperCase();
      const rFrom = table.rates?.[from];
      const rTo = table.rates?.[to];
      if (!rFrom || !rTo) {
        return {
          status: 'error',
          message: `Unsupported static currency "${!rFrom ? from : to}". Available: ${Object.keys(table.rates || {}).join(', ')}`,
        };
      }
      const converted = (amount / rFrom) * rTo;
      return {
        status: 'success',
        result: {
          amount,
          from,
          to,
          converted: Math.round(converted * 10000) / 10000,
          note: table.note || DEFAULT_RATES.note,
        },
      };
    },
  }),
];
