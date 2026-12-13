// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
// @ts-nocheck - These bodies work on untyped row data and are not typed yet. The golden tests in compute.test.ts hold their behavior.
import { defineNode, field, port } from '@initfinity/node-api';
import { frame } from '../frame.js';

const dfDescribeConfig = {};

export const dfDescribe = defineNode({
  type: 'df.describe',
  version: 1,
  inputs: { in: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()), rows: port.number() },
  config: dfDescribeConfig,
  run: (ports, ctx) =>
    frame(ctx, ports, dfDescribeConfig, (inputs) => {
      const arr = Array.isArray(inputs.in) ? inputs.in : [];
      const isObj = (r) => r !== null && typeof r === 'object' && !Array.isArray(r);
      const rows = arr.filter(isObj);
      const cols = [];
      const seen = new Set();
      for (const r of rows)
        for (const c of Object.keys(r))
          if (!seen.has(c)) {
            seen.add(c);
            cols.push(c);
          }
      const missing = (v) => v === null || v === undefined || v === '';

      const out = cols.map((c) => {
        const vals = rows.map((r) => r[c]);
        const present = vals.filter((v) => !missing(v));
        const types = new Set(present.map((v) => (Array.isArray(v) ? 'array' : typeof v)));
        const type = types.size === 0 ? 'empty' : types.size === 1 ? [...types][0] : 'mixed';
        const unique = new Set(present.map((v) => JSON.stringify(v))).size;
        const info = {
          column: c,
          type,
          count: present.length,
          nulls: vals.length - present.length,
          unique,
          min: null,
          max: null,
          mean: null,
        };
        if (type === 'number') {
          const nums = present.filter((v) => Number.isFinite(v));
          if (nums.length) {
            info.min = nums.reduce((a, b) => Math.min(a, b), Infinity);
            info.max = nums.reduce((a, b) => Math.max(a, b), -Infinity);
            info.mean = nums.reduce((a, b) => a + b, 0) / nums.length;
          }
        }
        return info;
      });
      return { out, rows: rows.length };
    }),
});

const dfFillNullConfig = {
  column: field.string({ default: '' }),
  mode: field.select(['value', 'previous', 'next', 'mean'], 'value'),
  value: field.string({ default: '' }),
};

export const dfFillNull = defineNode({
  type: 'df.fill-null',
  version: 1,
  inputs: { in: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()), filled: port.number() },
  config: dfFillNullConfig,
  run: (ports, ctx) =>
    frame(ctx, ports, dfFillNullConfig, (inputs) => {
      const arr = Array.isArray(inputs.in) ? inputs.in : [];
      const only = String(inputs.column || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const mode = String(inputs.mode || 'value');
      const missing = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
      const isObj = (r) => r !== null && typeof r === 'object' && !Array.isArray(r);

      const lit = (() => {
        const s = inputs.value === undefined || inputs.value === null ? '' : String(inputs.value);
        if (s.trim() !== '' && Number.isFinite(Number(s))) return Number(s);
        if (s === 'true') return true;
        if (s === 'false') return false;
        return s;
      })();

      const colSet = new Set();
      for (const r of arr) if (isObj(r)) for (const c of Object.keys(r)) colSet.add(c);
      const cols = only.length ? only : [...colSet];

      const out = arr.map((r) => (isObj(r) ? { ...r } : r));
      let filled = 0;
      for (const c of cols) {
        if (mode === 'mean') {
          const nums = arr
            .filter((r) => isObj(r) && !missing(r[c]) && Number.isFinite(Number(r[c])))
            .map((r) => Number(r[c]));
          if (!nums.length) continue;
          const mean = nums.reduce((x, y) => x + y, 0) / nums.length;
          for (const r of out)
            if (isObj(r) && missing(r[c])) {
              r[c] = mean;
              filled++;
            }
        } else if (mode === 'previous' || mode === 'next') {
          const idx = mode === 'previous' ? out.map((_, i) => i) : out.map((_, i) => out.length - 1 - i);
          let last;
          let have = false;
          for (const i of idx) {
            const r = out[i];
            if (!isObj(r)) continue;
            if (!missing(r[c])) {
              last = r[c];
              have = true;
            } else if (have) {
              r[c] = last;
              filled++;
            }
          }
        } else {
          for (const r of out)
            if (isObj(r) && missing(r[c])) {
              r[c] = lit;
              filled++;
            }
        }
      }
      return { out, filled };
    }),
});

const dfFilterConfig = {
  column: field.string({ default: '' }),
  operator: field.select(['==', '!=', '>', '<', '>=', '<=', 'contains', 'starts_with', 'ends_with'], '=='),
  value: field.string({ default: '' }),
};

export const dfFilter = defineNode({
  type: 'df.filter',
  version: 1,
  inputs: { in: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()), count: port.number() },
  config: dfFilterConfig,
  run: (ports, ctx) =>
    frame(ctx, ports, dfFilterConfig, (inputs) => {
      const arr = Array.isArray(inputs.in) ? inputs.in : [];
      const col = String(inputs.column || '');
      const op = String(inputs.operator || '==');
      const target = String(inputs.value ?? '');

      if (!col) return { out: arr, count: arr.length };

      const out = arr.filter((row) => {
        const raw = row?.[col];
        const rawStr = String(raw ?? '');
        const bothNumeric = !isNaN(Number(raw)) && !isNaN(Number(target)) && target !== '';
        const rv = bothNumeric ? Number(raw) : rawStr;
        const tv = bothNumeric ? Number(target) : target;

        switch (op) {
          case '==':
            return rv == tv;
          case '!=':
            return rv != tv;
          case '>':
            return rv > tv;
          case '<':
            return rv < tv;
          case '>=':
            return rv >= tv;
          case '<=':
            return rv <= tv;
          case 'contains':
            return rawStr.includes(target);
          case 'starts_with':
            return rawStr.startsWith(target);
          case 'ends_with':
            return rawStr.endsWith(target);
          default:
            return true;
        }
      });

      return { out, count: out.length };
    }),
});
