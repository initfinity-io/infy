// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
// @ts-nocheck - These bodies work on untyped row data and are not typed yet. The golden tests in compute.test.ts hold their behavior.
import { defineNode, field, NodeError, port } from '@initfinity/node-api';
import { frame } from '../frame.js';

const dfCastConfig = {
  column: field.string({ default: '' }),
  type: field.select(['number', 'integer', 'string', 'boolean', 'date'], 'number'),
  onError: field.select(['null', 'keep'], 'null'),
};

export const dfCast = defineNode({
  type: 'df.cast',
  version: 1,
  inputs: { in: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()), failed: port.number() },
  config: dfCastConfig,
  run: (ports, ctx) =>
    frame(ctx, ports, dfCastConfig, (inputs) => {
      const arr = Array.isArray(inputs.in) ? inputs.in : [];
      const cols = String(inputs.column || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const type = String(inputs.type || 'number');
      const keep = inputs.onError === 'keep';
      if (!cols.length) throw new NodeError('df-error', 'Name at least one column to convert');

      const FAIL = Symbol('fail');
      const convert = (v) => {
        if (v === null || v === undefined) return null;
        switch (type) {
          case 'string':
            return typeof v === 'object' ? JSON.stringify(v) : String(v);
          case 'number':
          case 'integer': {
            if (typeof v === 'string' && v.trim() === '') return FAIL;
            if (typeof v === 'boolean' || typeof v === 'object') return FAIL;
            const n = Number(typeof v === 'string' ? v.trim() : v);
            if (!Number.isFinite(n)) return FAIL;
            return type === 'integer' ? Math.trunc(n) : n;
          }
          case 'boolean': {
            if (typeof v === 'boolean') return v;
            const s = String(v).trim().toLowerCase();
            if (['true', '1', 'yes', 'y'].includes(s)) return true;
            if (['false', '0', 'no', 'n'].includes(s)) return false;
            return FAIL;
          }
          case 'date': {
            if (typeof v === 'object') return FAIL;
            const d = new Date(v);
            return Number.isNaN(d.getTime()) ? FAIL : d.toISOString();
          }
          default:
            return FAIL;
        }
      };

      let failed = 0;
      const out = arr.map((row) => {
        if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
        const o = { ...row };
        for (const c of cols) {
          if (!(c in o)) continue;
          const r = convert(o[c]);
          if (r === FAIL) {
            failed++;
            if (!keep) o[c] = null;
          } else o[c] = r;
        }
        return o;
      });
      return { out, failed };
    }),
});

const dfConcatConfig = { fill: field.boolean({ default: true }) };

export const dfConcat = defineNode({
  type: 'df.concat',
  version: 1,
  inputs: { a: port.any({ optional: true }), b: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()), count: port.number() },
  config: dfConcatConfig,
  run: (ports, ctx) =>
    frame(ctx, ports, dfConcatConfig, (inputs) => {
      const a = Array.isArray(inputs.a) ? inputs.a : [];
      const b = Array.isArray(inputs.b) ? inputs.b : [];
      const rows = a.concat(b);
      const fill = inputs.fill === undefined ? true : !!inputs.fill;
      if (!fill) return { out: rows, count: rows.length };

      const isObj = (r) => r !== null && typeof r === 'object' && !Array.isArray(r);
      const cols = [];
      const seen = new Set();
      for (const r of rows)
        if (isObj(r))
          for (const c of Object.keys(r))
            if (!seen.has(c)) {
              seen.add(c);
              cols.push(c);
            }
      const out = rows.map((r) => {
        if (!isObj(r)) return r;
        const o = {};
        for (const c of cols) o[c] = c in r ? r[c] : null;
        return o;
      });
      return { out, count: out.length };
    }),
});

const dfDeriveConfig = {
  column: field.string({ default: 'derived' }),
  left: field.string({ default: '' }),
  operator: field.select(['+', '-', '*', '/', '%', 'concat'], '+'),
  right: field.string({ default: '' }),
};

export const dfDerive = defineNode({
  type: 'df.derive',
  version: 1,
  inputs: { in: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()) },
  config: dfDeriveConfig,
  run: (ports, ctx) =>
    frame(ctx, ports, dfDeriveConfig, (inputs) => {
      const arr = Array.isArray(inputs.in) ? inputs.in : [];
      const newCol = String(inputs.column || 'derived');
      const leftKey = String(inputs.left ?? '');
      const rightKey = String(inputs.right ?? '');
      const op = String(inputs.operator || '+');

      const resolve = (row, key) => {
        if (key in row) return row[key];
        const n = Number(key);
        return isNaN(n) ? key : n;
      };

      const out = arr.map((row) => {
        if (!row || typeof row !== 'object') return row;
        const lv = resolve(row, leftKey);
        const rv = resolve(row, rightKey);
        let result;
        if (op === 'concat') {
          result = String(lv ?? '') + String(rv ?? '');
        } else {
          const ln = Number(lv);
          const rn = Number(rv);
          if (op === '+') result = ln + rn;
          else if (op === '-') result = ln - rn;
          else if (op === '*') result = ln * rn;
          else if (op === '/') result = rn !== 0 ? ln / rn : null;
          else if (op === '%') result = rn !== 0 ? ln % rn : null;
        }
        return { ...row, [newCol]: result };
      });

      return { out };
    }),
});

const dfFromJsonConfig = {};

export const dfFromJson = defineNode({
  type: 'df.from-json',
  version: 1,
  inputs: { in: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()), count: port.number() },
  config: dfFromJsonConfig,
  run: (ports, ctx) =>
    frame(ctx, ports, dfFromJsonConfig, (inputs) => {
      const raw = inputs.in;
      if (Array.isArray(raw)) {
        return { out: raw, count: raw.length };
      }
      if (typeof raw === 'string') {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return { out: parsed, count: parsed.length };
          return { out: [parsed], count: 1 };
        } catch (e) {
          throw new NodeError('df-error', String(e));
        }
      }
      if (raw !== null && raw !== undefined) {
        return { out: [raw], count: 1 };
      }
      return { out: [], count: 0 };
    }),
});
