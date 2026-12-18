import fs from 'node:fs';
import { z } from 'zod';
import { createTool, requireConfirm } from './_factory.js';
import { parseCsvRows, resolveWorkspacePath } from './files.js';

const GROUP = 'Data & CSV/JSON';

function readCsvInput({ csvText, filePath }) {
  let raw = csvText;
  if (!raw && filePath) {
    const abs = resolveWorkspacePath(filePath);
    if (!fs.existsSync(abs)) throw new Error(`CSV file "${filePath}" not found in workspace/.`);
    raw = fs.readFileSync(abs, 'utf8');
  }
  if (!raw || !raw.trim()) throw new Error('Provide either csvText or a workspace filePath.');
  const rows = parseCsvRows(raw.trim());
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows[0].map((h) => h.trim());
  const records = rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = (r[idx] ?? '').trim(); });
    return obj;
  });
  return { headers, records };
}

function recordsToCsv(headers, records) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...records.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}

function readTable({ csvText, filePath, records }) {
  if (Array.isArray(records)) {
    const headers = records.length ? Object.keys(records[0]) : [];
    return { headers, records };
  }
  return readCsvInput({ csvText, filePath });
}

function toNum(v) {
  if (v === '' || v === null || v === undefined) return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

const tableInputSchema = {
  csvText: z.string().optional(),
  filePath: z.string().optional(),
  records: z.array(z.record(z.string(), z.any())).optional(),
};

export const dataTools = [
  createTool(GROUP, {
    name: 'load_csv',
    description: 'Use when loading and parsing a CSV string or workspace CSV file into structured rows.',
    parameters: z.object({ csvText: z.string().optional(), filePath: z.string().optional() }),
    execute: (args) => {
      const { headers, records } = readCsvInput(args);
      return { status: 'success', result: { headers, rowCount: records.length, records } };
    },
  }),

  createTool(GROUP, {
    name: 'preview_data',
    description: 'Use when previewing the first N rows of a CSV string, workspace CSV, or JSON array.',
    parameters: z.object({ ...tableInputSchema, limit: z.number().int().min(1).max(100).optional() }),
    execute: ({ limit = 5, ...rest }) => {
      const { headers, records } = readTable(rest);
      return { status: 'success', result: { headers, totalRows: records.length, preview: records.slice(0, limit) } };
    },
  }),

  createTool(GROUP, {
    name: 'get_column_names',
    description: 'Use when inspecting the column names of a CSV or tabular dataset.',
    parameters: z.object(tableInputSchema),
    execute: (args) => ({ status: 'success', result: readTable(args).headers }),
  }),

  createTool(GROUP, {
    name: 'summary_statistics',
    description: 'Use when computing count, sum, mean, min, and max for every numeric column in a dataset.',
    parameters: z.object(tableInputSchema),
    execute: (args) => {
      const { headers, records } = readTable(args);
      const stats = {};
      for (const h of headers) {
        const nums = records.map((r) => toNum(r[h])).filter((n) => !Number.isNaN(n));
        if (nums.length > 0) {
          const sum = nums.reduce((a, b) => a + b, 0);
          stats[h] = {
            count: nums.length,
            sum,
            mean: Math.round((sum / nums.length) * 10000) / 10000,
            min: Math.min(...nums),
            max: Math.max(...nums),
          };
        }
      }
      return { status: 'success', result: stats };
    },
  }),

  createTool(GROUP, {
    name: 'filter_rows',
    description: 'Use when filtering dataset rows where a column matches ==, !=, >, >=, <, <=, or contains.',
    parameters: z.object({
      ...tableInputSchema,
      column: z.string().min(1),
      operator: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains']),
      value: z.union([z.string(), z.number()]),
    }),
    execute: ({ column, operator, value, ...rest }) => {
      const { records } = readTable(rest);
      const filtered = records.filter((row) => {
        const cell = row[column];
        if (cell === undefined) return false;
        if (operator === 'contains') return String(cell).toLowerCase().includes(String(value).toLowerCase());
        const nCell = toNum(cell);
        const nVal = toNum(value);
        if (!Number.isNaN(nCell) && !Number.isNaN(nVal)) {
          if (operator === 'eq') return nCell === nVal;
          if (operator === 'neq') return nCell !== nVal;
          if (operator === 'gt') return nCell > nVal;
          if (operator === 'gte') return nCell >= nVal;
          if (operator === 'lt') return nCell < nVal;
          if (operator === 'lte') return nCell <= nVal;
        }
        return operator === 'eq' ? String(cell) === String(value) : operator === 'neq' ? String(cell) !== String(value) : false;
      });
      return { status: 'success', result: { count: filtered.length, records: filtered } };
    },
  }),

  createTool(GROUP, {
    name: 'sort_rows',
    description: 'Use when sorting dataset rows by a column ascending or descending.',
    parameters: z.object({
      ...tableInputSchema,
      column: z.string().min(1),
      order: z.enum(['asc', 'desc']).optional(),
    }),
    execute: ({ column, order = 'asc', ...rest }) => {
      const { records } = readTable(rest);
      const sorted = [...records].sort((a, b) => {
        const na = toNum(a[column]);
        const nb = toNum(b[column]);
        const cmp = !Number.isNaN(na) && !Number.isNaN(nb) ? na - nb : String(a[column] ?? '').localeCompare(String(b[column] ?? ''));
        return order === 'desc' ? -cmp : cmp;
      });
      return { status: 'success', result: sorted };
    },
  }),

  createTool(GROUP, {
    name: 'group_by_aggregate',
    description: 'Use when grouping rows by a category column and computing count, sum, or avg on a metric column.',
    parameters: z.object({
      ...tableInputSchema,
      groupBy: z.string().min(1),
      valueColumn: z.string().optional(),
      agg: z.enum(['count', 'sum', 'avg']).optional(),
    }),
    execute: ({ groupBy, valueColumn, agg = 'count', ...rest }) => {
      const { records } = readTable(rest);
      const groups = new Map();
      for (const r of records) {
        const key = String(r[groupBy] ?? '(empty)');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      }
      const out = {};
      for (const [k, rows] of groups.entries()) {
        if (agg === 'count' || !valueColumn) {
          out[k] = rows.length;
        } else {
          const nums = rows.map((r) => toNum(r[valueColumn])).filter((n) => !Number.isNaN(n));
          const sum = nums.reduce((a, b) => a + b, 0);
          out[k] = agg === 'sum' ? sum : nums.length ? sum / nums.length : 0;
        }
      }
      return { status: 'success', result: out };
    },
  }),

  createTool(GROUP, {
    name: 'pivot_table',
    description: 'Use when creating a 2D pivot summary across a row column and a column-header field.',
    parameters: z.object({
      ...tableInputSchema,
      rowField: z.string().min(1),
      colField: z.string().min(1),
      valueField: z.string().optional(),
      agg: z.enum(['count', 'sum']).optional(),
    }),
    execute: ({ rowField, colField, valueField, agg = 'count', ...rest }) => {
      const { records } = readTable(rest);
      const table = {};
      for (const r of records) {
        const rk = String(r[rowField] ?? '(empty)');
        const ck = String(r[colField] ?? '(empty)');
        if (!table[rk]) table[rk] = {};
        const delta = agg === 'sum' && valueField ? (toNum(r[valueField]) || 0) : 1;
        table[rk][ck] = (table[rk][ck] || 0) + delta;
      }
      return { status: 'success', result: table };
    },
  }),

  createTool(GROUP, {
    name: 'find_missing_values',
    description: 'Use when counting blank, null, or missing values per column in a dataset.',
    parameters: z.object(tableInputSchema),
    execute: (args) => {
      const { headers, records } = readTable(args);
      const missing = {};
      for (const h of headers) {
        missing[h] = records.filter((r) => r[h] === undefined || r[h] === null || String(r[h]).trim() === '').length;
      }
      return { status: 'success', result: { totalRows: records.length, missingByColumn: missing } };
    },
  }),

  createTool(GROUP, {
    name: 'remove_duplicate_rows',
    description: 'Use when removing duplicate records from a dataset (all columns or a subset key).',
    parameters: z.object({ ...tableInputSchema, keyColumns: z.array(z.string()).optional() }),
    execute: ({ keyColumns, ...rest }) => {
      const { headers, records } = readTable(rest);
      const cols = keyColumns?.length ? keyColumns : headers;
      const seen = new Set();
      const unique = [];
      for (const r of records) {
        const sig = JSON.stringify(cols.map((c) => r[c] ?? null));
        if (!seen.has(sig)) { seen.add(sig); unique.push(r); }
      }
      return { status: 'success', result: { originalCount: records.length, uniqueCount: unique.length, records: unique } };
    },
  }),

  createTool(GROUP, {
    name: 'compute_correlation',
    description: 'Use when calculating Pearson correlation (-1 to +1) between two numeric dataset columns.',
    parameters: z.object({ ...tableInputSchema, columnX: z.string().min(1), columnY: z.string().min(1) }),
    execute: ({ columnX, columnY, ...rest }) => {
      const { records } = readTable(rest);
      const pairs = records
        .map((r) => [toNum(r[columnX]), toNum(r[columnY])])
        .filter(([x, y]) => !Number.isNaN(x) && !Number.isNaN(y));
      if (pairs.length < 2) return { status: 'error', message: 'Need at least 2 valid numeric pairs.' };
      const mx = pairs.reduce((s, [x]) => s + x, 0) / pairs.length;
      const my = pairs.reduce((s, [, y]) => s + y, 0) / pairs.length;
      let num = 0, dx2 = 0, dy2 = 0;
      for (const [x, y] of pairs) {
        num += (x - mx) * (y - my);
        dx2 += (x - mx) ** 2;
        dy2 += (y - my) ** 2;
      }
      const denom = Math.sqrt(dx2 * dy2);
      const r = denom === 0 ? 0 : Math.round((num / denom) * 10000) / 10000;
      return { status: 'success', result: { pairs: pairs.length, correlation: r } };
    },
  }),

  createTool(GROUP, {
    name: 'value_counts',
    description: 'Use when counting how often each unique value appears in a dataset column.',
    parameters: z.object({ ...tableInputSchema, column: z.string().min(1) }),
    execute: ({ column, ...rest }) => {
      const { records } = readTable(rest);
      const counts = {};
      for (const r of records) {
        const k = String(r[column] ?? '(empty)');
        counts[k] = (counts[k] || 0) + 1;
      }
      return { status: 'success', result: counts };
    },
  }),

  createTool(GROUP, {
    name: 'prepare_chart_data',
    description: 'Use when building labels and values arrays ready to plot bar, line, or pie charts from table data.',
    parameters: z.object({
      ...tableInputSchema,
      labelColumn: z.string().min(1),
      valueColumn: z.string().min(1),
      chartType: z.enum(['bar', 'line', 'pie']).optional(),
    }),
    execute: ({ labelColumn, valueColumn, chartType = 'bar', ...rest }) => {
      const { records } = readTable(rest);
      return {
        status: 'success',
        result: {
          chartType,
          labels: records.map((r) => String(r[labelColumn] ?? '')),
          values: records.map((r) => toNum(r[valueColumn]) || 0),
        },
      };
    },
  }),

  createTool(GROUP, {
    name: 'format_validate_json',
    description: 'Use when validating whether a JSON string is valid and pretty-printing it cleanly.',
    parameters: z.object({ jsonText: z.string().min(1), indent: z.number().int().min(0).max(8).optional() }),
    execute: ({ jsonText, indent = 2 }) => {
      const parsed = JSON.parse(jsonText);
      return { status: 'success', result: { valid: true, formatted: JSON.stringify(parsed, null, indent) } };
    },
  }),

  createTool(GROUP, {
    name: 'query_json',
    description: 'Use when extracting a nested property or array element from JSON using dot path like user.items.0.name.',
    parameters: z.object({ jsonText: z.string().min(1), path: z.string().min(1) }),
    execute: ({ jsonText, path: dotPath }) => {
      let cur = JSON.parse(jsonText);
      for (const seg of dotPath.split('.').filter(Boolean)) {
        if (cur === null || cur === undefined) return { status: 'error', message: `Path "${dotPath}" not found.` };
        cur = cur[seg];
      }
      return { status: 'success', result: cur };
    },
  }),

  createTool(GROUP, {
    name: 'csv_to_json',
    description: 'Use when converting CSV text (or a workspace CSV file) into JSON objects.',
    parameters: z.object({ csvText: z.string().optional(), filePath: z.string().optional() }),
    execute: (args) => {
      const { records } = readCsvInput(args);
      return { status: 'success', result: JSON.stringify(records, null, 2) };
    },
  }),

  createTool(GROUP, {
    name: 'json_to_csv',
    description: 'Use when converting a JSON array of objects into CSV text.',
    parameters: z.object({ jsonText: z.string().min(2) }),
    execute: ({ jsonText }) => {
      const arr = JSON.parse(jsonText);
      if (!Array.isArray(arr) || !arr.length) return { status: 'error', message: 'Provide a non-empty JSON array of objects.' };
      const headers = [...new Set(arr.flatMap((o) => Object.keys(o || {})))];
      return { status: 'success', result: recordsToCsv(headers, arr) };
    },
  }),

  createTool(GROUP, {
    name: 'merge_csvs',
    description: 'Use when joining two CSV datasets on a shared key column (inner or left join).',
    parameters: z.object({
      leftCsv: z.string().min(1),
      rightCsv: z.string().min(1),
      keyColumn: z.string().min(1),
      joinType: z.enum(['inner', 'left']).optional(),
    }),
    execute: ({ leftCsv, rightCsv, keyColumn, joinType = 'inner' }) => {
      const left = readCsvInput({ csvText: leftCsv });
      const right = readCsvInput({ csvText: rightCsv });
      const rightIndex = new Map();
      for (const r of right.records) {
        const k = r[keyColumn];
        if (!rightIndex.has(k)) rightIndex.set(k, []);
        rightIndex.get(k).push(r);
      }
      const merged = [];
      for (const l of left.records) {
        const matches = rightIndex.get(l[keyColumn]);
        if (matches?.length) {
          for (const m of matches) merged.push({ ...l, ...m });
        } else if (joinType === 'left') {
          merged.push({ ...l });
        }
      }
      return { status: 'success', result: { rowCount: merged.length, records: merged } };
    },
  }),

  createTool(GROUP, {
    name: 'rename_column',
    description: 'Use when renaming a column across all rows of a CSV or JSON table.',
    parameters: z.object({ ...tableInputSchema, oldName: z.string().min(1), newName: z.string().min(1) }),
    execute: ({ oldName, newName, ...rest }) => {
      const { headers, records } = readTable(rest);
      if (!headers.includes(oldName)) return { status: 'error', message: `Column "${oldName}" not found.` };
      const newHeaders = headers.map((h) => (h === oldName ? newName : h));
      const updated = records.map((r) => {
        const copy = {};
        for (const h of headers) copy[h === oldName ? newName : h] = r[h];
        return copy;
      });
      return { status: 'success', result: { headers: newHeaders, records: updated } };
    },
  }),

  createTool(GROUP, {
    name: 'export_data_result',
    description: 'Use when saving processed CSV or JSON records into workspace/ (overwriting requires confirm: true).',
    parameters: z.object({
      filePath: z.string().min(1),
      format: z.enum(['csv', 'json']),
      records: z.array(z.record(z.string(), z.any())),
      confirm: z.boolean().optional(),
    }),
    execute: async ({ filePath, format, records, confirm }) => {
      const abs = resolveWorkspacePath(filePath);
      if (fs.existsSync(abs)) {
        const guard = requireConfirm(confirm, `overwriting "${filePath}"`);
        if (guard) return guard;
      }
      const headers = records.length ? [...new Set(records.flatMap((r) => Object.keys(r)))] : [];
      const text = format === 'json' ? JSON.stringify(records, null, 2) : recordsToCsv(headers, records);
      await fs.promises.mkdir(fs.dirname ? path.dirname(abs) : (await import('node:path')).default.dirname(abs), { recursive: true }).catch(() => {});
      const { default: pathMod } = await import('node:path');
      await fs.promises.mkdir(pathMod.dirname(abs), { recursive: true });
      await fs.promises.writeFile(abs, text, 'utf8');
      return { status: 'success', result: { filePath, format, rows: records.length } };
    },
  }),
];
