import crypto from 'node:crypto';
import { z } from 'zod';
import { createTool } from './_factory.js';

const GROUP = 'Math';

// Safe recursive-descent arithmetic parser (no eval or Function constructor).
function safeEvalMath(expr) {
  const tokens = [];
  let i = 0;
  const s = expr.replace(/\s+/g, '');
  while (i < s.length) {
    const ch = s[i];
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < s.length && /[0-9.]/.test(s[i])) numStr += s[i++];
      const num = Number(numStr);
      if (Number.isNaN(num)) throw new Error(`Invalid number "${numStr}"`);
      tokens.push({ type: 'num', value: num });
    } else if ('+-*/%^()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
    } else {
      throw new Error(`Unsupported character "${ch}" in expression`);
    }
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseExpr() {
    let left = parseTerm();
    while (peek()?.value === '+' || peek()?.value === '-') {
      const op = next().value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek()?.value === '*' || peek()?.value === '/' || peek()?.value === '%') {
      const op = next().value;
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) throw new Error('Division by zero');
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
    }
    return left;
  }

  function parsePower() {
    let base = parseUnary();
    if (peek()?.value === '^') {
      next();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary() {
    if (peek()?.value === '-') { next(); return -parseUnary(); }
    if (peek()?.value === '+') { next(); return parseUnary(); }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = next();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.type === 'num') return tok.value;
    if (tok.value === '(') {
      const val = parseExpr();
      if (next()?.value !== ')') throw new Error('Missing closing parenthesis');
      return val;
    }
    throw new Error(`Unexpected token "${tok.value}"`);
  }

  const result = parseExpr();
  if (pos < tokens.length) throw new Error('Unexpected trailing input');
  return result;
}

function gcd(a, b) {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) [x, y] = [y, x % y];
  return x;
}

function intToWords(n) {
  if (!Number.isInteger(n) || Math.abs(n) > 999999999) {
    throw new Error('Provide an integer between -999,999,999 and 999,999,999');
  }
  if (n === 0) return 'zero';
  if (n < 0) return `minus ${intToWords(-n)}`;
  const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
    'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

  const under1000 = (num) => {
    const parts = [];
    if (num >= 100) {
      parts.push(`${ones[Math.floor(num / 100)]} hundred`);
      num %= 100;
    }
    if (num >= 20) {
      parts.push(tens[Math.floor(num / 10)] + (num % 10 ? `-${ones[num % 10]}` : ''));
    } else if (num > 0) {
      parts.push(ones[num]);
    }
    return parts.join(' ');
  };

  const out = [];
  if (n >= 1000000) { out.push(`${under1000(Math.floor(n / 1000000))} million`); n %= 1000000; }
  if (n >= 1000) { out.push(`${under1000(Math.floor(n / 1000))} thousand`); n %= 1000; }
  if (n > 0) out.push(under1000(n));
  return out.join(' ');
}

export const mathTools = [
  createTool(GROUP, {
    name: 'calculate_expression',
    description: 'Use when evaluating arithmetic expressions with +, -, *, /, %, ^, and parentheses safely.',
    parameters: z.object({ expression: z.string().min(1).max(300) }),
    execute: ({ expression }) => ({ status: 'success', result: safeEvalMath(expression) }),
  }),

  createTool(GROUP, {
    name: 'calculate_percentage',
    description: 'Use when computing what percent X is of Y, X% of Y, or percentage change from X to Y.',
    parameters: z.object({
      mode: z.enum(['percent_of', 'what_percent', 'percent_change']),
      a: z.number(),
      b: z.number(),
    }),
    execute: ({ mode, a, b }) => {
      if (mode === 'percent_of') return { status: 'success', result: (a / 100) * b };
      if (a === 0 && mode === 'percent_change') return { status: 'error', message: 'Base value cannot be 0' };
      if (b === 0 && mode === 'what_percent') return { status: 'error', message: 'Total value cannot be 0' };
      if (mode === 'what_percent') return { status: 'success', result: (a / b) * 100 };
      return { status: 'success', result: ((b - a) / a) * 100 };
    },
  }),

  createTool(GROUP, {
    name: 'simplify_ratio',
    description: 'Use when simplifying a ratio of integers like 12:18 into simplest form.',
    parameters: z.object({
      values: z.array(z.number().int()).min(2).max(10),
    }),
    execute: ({ values }) => {
      const g = values.reduce((acc, v) => gcd(acc, v));
      if (g === 0) return { status: 'error', message: 'Ratio cannot be all zeros' };
      const simplified = values.map((v) => v / g);
      return { status: 'success', result: { simplified, formatted: simplified.join(':') } };
    },
  }),

  createTool(GROUP, {
    name: 'compute_averages',
    description: 'Use when calculating the mean (average), median, and mode of a list of numbers.',
    parameters: z.object({ numbers: z.array(z.number()).min(1).max(10000) }),
    execute: ({ numbers }) => {
      const sorted = [...numbers].sort((a, b) => a - b);
      const mean = numbers.reduce((s, x) => s + x, 0) / numbers.length;
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      const counts = new Map();
      let maxCount = 0;
      for (const n of numbers) {
        const c = (counts.get(n) || 0) + 1;
        counts.set(n, c);
        if (c > maxCount) maxCount = c;
      }
      const mode = maxCount > 1 ? [...counts.entries()].filter(([, c]) => c === maxCount).map(([v]) => v) : [];
      return { status: 'success', result: { mean, median, mode } };
    },
  }),

  createTool(GROUP, {
    name: 'compute_std_dev',
    description: 'Use when computing variance and standard deviation (population or sample) of numbers.',
    parameters: z.object({
      numbers: z.array(z.number()).min(1).max(10000),
      sample: z.boolean().optional(),
    }),
    execute: ({ numbers, sample = false }) => {
      if (sample && numbers.length < 2) return { status: 'error', message: 'Sample std dev needs at least 2 numbers' };
      const mean = numbers.reduce((s, x) => s + x, 0) / numbers.length;
      const sq = numbers.reduce((s, x) => s + (x - mean) ** 2, 0);
      const variance = sq / (sample ? numbers.length - 1 : numbers.length);
      return { status: 'success', result: { mean, variance, stdDev: Math.sqrt(variance) } };
    },
  }),

  createTool(GROUP, {
    name: 'check_prime',
    description: 'Use when checking whether a positive integer is a prime number.',
    parameters: z.object({ n: z.number().int().min(0).max(1e12) }),
    execute: ({ n }) => {
      if (n < 2) return { status: 'success', result: { n, isPrime: false } };
      if (n === 2) return { status: 'success', result: { n, isPrime: true } };
      if (n % 2 === 0) return { status: 'success', result: { n, isPrime: false } };
      for (let d = 3; d * d <= n; d += 2) {
        if (n % d === 0) return { status: 'success', result: { n, isPrime: false, factor: d } };
      }
      return { status: 'success', result: { n, isPrime: true } };
    },
  }),

  createTool(GROUP, {
    name: 'compute_gcd',
    description: 'Use when finding the Greatest Common Divisor (GCD) of integers.',
    parameters: z.object({ numbers: z.array(z.number().int()).min(2).max(20) }),
    execute: ({ numbers }) => ({ status: 'success', result: numbers.reduce((a, b) => gcd(a, b)) }),
  }),

  createTool(GROUP, {
    name: 'compute_lcm',
    description: 'Use when finding the Least Common Multiple (LCM) of integers.',
    parameters: z.object({ numbers: z.array(z.number().int()).min(2).max(20) }),
    execute: ({ numbers }) => {
      const lcm2 = (a, b) => (a === 0 || b === 0 ? 0 : Math.abs(a * b) / gcd(a, b));
      return { status: 'success', result: numbers.reduce((a, b) => lcm2(a, b)) };
    },
  }),

  createTool(GROUP, {
    name: 'compute_factorial',
    description: 'Use when calculating the factorial n! of a non-negative integer (0 to 170).',
    parameters: z.object({ n: z.number().int().min(0).max(170) }),
    execute: ({ n }) => {
      let res = 1;
      for (let i = 2; i <= n; i++) res *= i;
      return { status: 'success', result: res };
    },
  }),

  createTool(GROUP, {
    name: 'compute_power_root',
    description: 'Use when raising a number to a power or finding its nth root.',
    parameters: z.object({
      mode: z.enum(['power', 'root']),
      base: z.number(),
      exponentOrDegree: z.number(),
    }),
    execute: ({ mode, base, exponentOrDegree }) => {
      if (mode === 'power') return { status: 'success', result: Math.pow(base, exponentOrDegree) };
      if (exponentOrDegree === 0) return { status: 'error', message: 'Root degree cannot be 0' };
      if (base < 0 && exponentOrDegree % 2 === 0) return { status: 'error', message: 'Even root of negative number is complex' };
      const sign = base < 0 ? -1 : 1;
      return { status: 'success', result: sign * Math.pow(Math.abs(base), 1 / exponentOrDegree) };
    },
  }),

  createTool(GROUP, {
    name: 'round_number',
    description: 'Use when rounding a number to a specific decimal precision or nearest integer.',
    parameters: z.object({
      value: z.number(),
      decimals: z.number().int().min(0).max(12).optional(),
      mode: z.enum(['nearest', 'floor', 'ceil']).optional(),
    }),
    execute: ({ value, decimals = 2, mode = 'nearest' }) => {
      const f = 10 ** decimals;
      const out = mode === 'floor' ? Math.floor(value * f) / f : mode === 'ceil' ? Math.ceil(value * f) / f : Math.round(value * f) / f;
      return { status: 'success', result: out };
    },
  }),

  createTool(GROUP, {
    name: 'number_to_words',
    description: 'Use when spelling an integer out in English words.',
    parameters: z.object({ number: z.number().int().min(-999999999).max(999999999) }),
    execute: ({ number }) => ({ status: 'success', result: intToWords(number) }),
  }),

  createTool(GROUP, {
    name: 'convert_base',
    description: 'Use when converting an integer between binary, octal, decimal, and hexadecimal (bases 2-36).',
    parameters: z.object({
      value: z.string().min(1).max(100),
      fromBase: z.number().int().min(2).max(36),
      toBase: z.number().int().min(2).max(36),
    }),
    execute: ({ value, fromBase, toBase }) => {
      const parsed = parseInt(value.trim(), fromBase);
      if (Number.isNaN(parsed)) return { status: 'error', message: `"${value}" is not valid in base ${fromBase}` };
      return { status: 'success', result: parsed.toString(toBase).toUpperCase() };
    },
  }),

  createTool(GROUP, {
    name: 'random_number',
    description: 'Use when generating a cryptographically random integer or decimal in a range.',
    parameters: z.object({
      min: z.number(),
      max: z.number(),
      integer: z.boolean().optional(),
    }),
    execute: ({ min, max, integer = true }) => {
      if (min > max) return { status: 'error', message: 'min must be <= max' };
      if (integer) {
        const lo = Math.ceil(min), hi = Math.floor(max);
        return { status: 'success', result: crypto.randomInt(lo, hi + 1) };
      }
      const u = crypto.randomInt(0, 1000000) / 1000000;
      return { status: 'success', result: min + u * (max - min) };
    },
  }),

  createTool(GROUP, {
    name: 'solve_quadratic',
    description: 'Use when solving a quadratic equation ax^2 + bx + c = 0 for real or complex roots.',
    parameters: z.object({ a: z.number(), b: z.number(), c: z.number() }),
    execute: ({ a, b, c }) => {
      if (a === 0) {
        if (b === 0) return { status: 'error', message: 'Not a valid equation (a and b are 0)' };
        return { status: 'success', result: { roots: [-c / b], type: 'linear' } };
      }
      const disc = b * b - 4 * a * c;
      if (disc > 0) {
        return {
          status: 'success',
          result: { discriminant: disc, roots: [(-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a)], type: 'two_real' },
        };
      }
      if (disc === 0) {
        return { status: 'success', result: { discriminant: 0, roots: [-b / (2 * a)], type: 'one_real' } };
      }
      const real = -b / (2 * a);
      const imag = Math.sqrt(-disc) / (2 * a);
      return {
        status: 'success',
        result: { discriminant: disc, roots: [`${real} + ${imag}i`, `${real} - ${imag}i`], type: 'complex' },
      };
    },
  }),
];
