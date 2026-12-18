import { z } from 'zod';
import { createTool } from './_factory.js';

const GROUP = 'Unit Conversion';

function convertViaFactor(value, from, to, factors) {
  const f = factors[from];
  const t = factors[to];
  if (f === undefined || t === undefined) throw new Error(`Unsupported unit "${from}" or "${to}"`);
  return (value * f) / t;
}

export const unitTools = [
  createTool(GROUP, {
    name: 'convert_length',
    description: 'Use when converting lengths offline between mm, cm, m, km, in, ft, yd, and mi.',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['mm', 'cm', 'm', 'km', 'in', 'ft', 'yd', 'mi']),
      to: z.enum(['mm', 'cm', 'm', 'km', 'in', 'ft', 'yd', 'mi']),
    }),
    execute: ({ value, from, to }) => ({
      status: 'success',
      result: convertViaFactor(value, from, to, {
        mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344,
      }),
    }),
  }),

  createTool(GROUP, {
    name: 'convert_weight',
    description: 'Use when converting mass/weight offline between mg, g, kg, t, oz, and lb.',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['mg', 'g', 'kg', 't', 'oz', 'lb']),
      to: z.enum(['mg', 'g', 'kg', 't', 'oz', 'lb']),
    }),
    execute: ({ value, from, to }) => ({
      status: 'success',
      result: convertViaFactor(value, from, to, {
        mg: 0.001, g: 1, kg: 1000, t: 1000000, oz: 28.349523125, lb: 453.59237,
      }),
    }),
  }),

  createTool(GROUP, {
    name: 'convert_temperature',
    description: 'Use when converting temperatures offline between Celsius (C), Fahrenheit (F), and Kelvin (K).',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['C', 'F', 'K']),
      to: z.enum(['C', 'F', 'K']),
    }),
    execute: ({ value, from, to }) => {
      let c = value;
      if (from === 'F') c = ((value - 32) * 5) / 9;
      else if (from === 'K') c = value - 273.15;
      const out = to === 'C' ? c : to === 'F' ? (c * 9) / 5 + 32 : c + 273.15;
      return { status: 'success', result: Math.round(out * 10000) / 10000 };
    },
  }),

  createTool(GROUP, {
    name: 'convert_volume',
    description: 'Use when converting liquid volumes offline between ml, l, gal, qt, pt, and fl_oz.',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['ml', 'l', 'gal', 'qt', 'pt', 'fl_oz']),
      to: z.enum(['ml', 'l', 'gal', 'qt', 'pt', 'fl_oz']),
    }),
    execute: ({ value, from, to }) => ({
      status: 'success',
      result: convertViaFactor(value, from, to, {
        ml: 0.001, l: 1, gal: 3.785411784, qt: 0.946352946, pt: 0.473176473, fl_oz: 0.0295735296,
      }),
    }),
  }),

  createTool(GROUP, {
    name: 'convert_speed',
    description: 'Use when converting speeds offline between mps, kmh, mph, and knots.',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['mps', 'kmh', 'mph', 'knots']),
      to: z.enum(['mps', 'kmh', 'mph', 'knots']),
    }),
    execute: ({ value, from, to }) => ({
      status: 'success',
      result: convertViaFactor(value, from, to, {
        mps: 1, kmh: 1 / 3.6, mph: 0.44704, knots: 0.514444444,
      }),
    }),
  }),

  createTool(GROUP, {
    name: 'convert_area',
    description: 'Use when converting areas offline between sqm, sqkm, sqft, acre, and hectare.',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['sqm', 'sqkm', 'sqft', 'acre', 'hectare']),
      to: z.enum(['sqm', 'sqkm', 'sqft', 'acre', 'hectare']),
    }),
    execute: ({ value, from, to }) => ({
      status: 'success',
      result: convertViaFactor(value, from, to, {
        sqm: 1, sqkm: 1000000, sqft: 0.09290304, acre: 4046.8564224, hectare: 10000,
      }),
    }),
  }),

  createTool(GROUP, {
    name: 'convert_data_size',
    description: 'Use when converting digital storage units offline between B, KB, MB, GB, and TB (1024-based).',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['B', 'KB', 'MB', 'GB', 'TB']),
      to: z.enum(['B', 'KB', 'MB', 'GB', 'TB']),
    }),
    execute: ({ value, from, to }) => ({
      status: 'success',
      result: convertViaFactor(value, from, to, {
        B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4,
      }),
    }),
  }),

  createTool(GROUP, {
    name: 'convert_time_unit',
    description: 'Use when converting durations offline between ms, s, min, hr, day, and week.',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['ms', 's', 'min', 'hr', 'day', 'week']),
      to: z.enum(['ms', 's', 'min', 'hr', 'day', 'week']),
    }),
    execute: ({ value, from, to }) => ({
      status: 'success',
      result: convertViaFactor(value, from, to, {
        ms: 0.001, s: 1, min: 60, hr: 3600, day: 86400, week: 604800,
      }),
    }),
  }),

  createTool(GROUP, {
    name: 'convert_energy',
    description: 'Use when converting energy offline between J, kJ, cal, kcal, Wh, and kWh.',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['J', 'kJ', 'cal', 'kcal', 'Wh', 'kWh']),
      to: z.enum(['J', 'kJ', 'cal', 'kcal', 'Wh', 'kWh']),
    }),
    execute: ({ value, from, to }) => ({
      status: 'success',
      result: convertViaFactor(value, from, to, {
        J: 1, kJ: 1000, cal: 4.184, kcal: 4184, Wh: 3600, kWh: 3600000,
      }),
    }),
  }),

  createTool(GROUP, {
    name: 'convert_cooking_measure',
    description: 'Use when converting kitchen measures offline between tsp, tbsp, cup, ml, and fl_oz.',
    parameters: z.object({
      value: z.number(),
      from: z.enum(['tsp', 'tbsp', 'cup', 'ml', 'fl_oz']),
      to: z.enum(['tsp', 'tbsp', 'cup', 'ml', 'fl_oz']),
    }),
    execute: ({ value, from, to }) => ({
      status: 'success',
      result: convertViaFactor(value, from, to, {
        ml: 1, tsp: 4.92892, tbsp: 14.7868, fl_oz: 29.5735, cup: 236.588,
      }),
    }),
  }),
];
