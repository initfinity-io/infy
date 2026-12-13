// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
// @ts-nocheck - These bodies work on untyped row data and are not typed yet. The golden tests in compute.test.ts hold their behavior.
import { defineNode, field, NodeError, port } from '@initfinity/node-api';
import { frame } from '../frame.js';

const dfGroupbyConfig = {
  by: field.string({ default: '' }),
  aggregate: field.select(['count', 'sum', 'mean', 'min', 'max'], 'count'),
  value: field.string({ default: '' }),
  aggregates: field.string({ default: '' }),
};

export const dfGroupby = defineNode({
  type: 'df.groupby',
  version: 1,
  inputs: { in: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()), groups: port.number() },
  config: dfGroupbyConfig,
  run: (ports, ctx) =>
    frame(ctx, ports, dfGroupbyConfig, (inputs) => {
      const arr = Array.isArray(inputs.in) ? inputs.in : [];
      const byCols = String(inputs.by || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const agg = String(inputs.aggregate || 'count');
      const valCol = String(inputs.value || '');
      const spec = String(inputs.aggregates || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);

      if (!byCols.length) return { out: [], groups: 0 };

      const groups = new Map();
      for (const row of arr) {
        const keys = byCols.map((c) => row?.[c]);
        const k = JSON.stringify(keys);
        if (!groups.has(k)) groups.set(k, { keys, rows: [] });
        groups.get(k).rows.push(row);
      }

      if (spec.length) {
        // Several aggregates at once: "count", "sum:amount", "mean:price" ...
        // Columns are named count, sum_amount, mean_price. Empty and non-numeric values are skipped.
        const FNS = ['count', 'sum', 'mean', 'min', 'max', 'median', 'first', 'last', 'distinct'];
        const parsed = spec.map((t) => {
          const i = t.indexOf(':');
          const fn = (i < 0 ? t : t.slice(0, i)).trim();
          const col = i < 0 ? '' : t.slice(i + 1).trim();
          if (!FNS.includes(fn)) throw new Error('Unknown aggregate "' + fn + '"; use ' + FNS.join(', '));
          if (fn !== 'count' && !col) throw new Error('"' + fn + '" needs a column, e.g. ' + fn + ':amount');
          return { fn, col, name: fn === 'count' && !col ? 'count' : fn + '_' + col };
        });
        const out = [];
        for (const { keys, rows } of groups.values()) {
          const rec = {};
          byCols.forEach((c, i) => {
            rec[c] = keys[i];
          });
          for (const { fn, col, name } of parsed) {
            const raw = rows.map((r) => r?.[col]);
            const present = raw.filter((v) => v !== null && v !== undefined && v !== '');
            const nums = present.map(Number).filter((n) => Number.isFinite(n));
            let v = null;
            if (fn === 'count') v = col ? present.length : rows.length;
            else if (fn === 'distinct') v = new Set(present.map((x) => JSON.stringify(x))).size;
            else if (fn === 'first') v = present.length ? present[0] : null;
            else if (fn === 'last') v = present.length ? present[present.length - 1] : null;
            else if (nums.length) {
              if (fn === 'sum') v = nums.reduce((a, b) => a + b, 0);
              else if (fn === 'mean') v = nums.reduce((a, b) => a + b, 0) / nums.length;
              else if (fn === 'min') v = nums.reduce((a, b) => Math.min(a, b), Infinity);
              else if (fn === 'max') v = nums.reduce((a, b) => Math.max(a, b), -Infinity);
              else if (fn === 'median') {
                const s = nums.slice().sort((a, b) => a - b);
                const m = Math.floor(s.length / 2);
                v = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
              }
            }
            rec[name] = v;
          }
          out.push(rec);
        }
        return { out, groups: out.length };
      }

      const out = [];
      for (const { keys, rows } of groups.values()) {
        let result;
        if (agg === 'count') {
          result = rows.length;
        } else {
          const nums = rows.map((r) => Number(r?.[valCol])).filter((n) => !isNaN(n));
          if (agg === 'sum') result = nums.reduce((a, b) => a + b, 0);
          else if (agg === 'mean') result = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
          else if (agg === 'min') result = nums.length ? Math.min(...nums) : null;
          else if (agg === 'max') result = nums.length ? Math.max(...nums) : null;
        }
        const rec = {};
        byCols.forEach((c, i) => {
          rec[c] = keys[i];
        });
        rec[agg] = result;
        out.push(rec);
      }

      return { out, groups: out.length };
    }),
});

const dfJoinConfig = {
  leftKey: field.string({ default: '' }),
  rightKey: field.string({ default: '' }),
  how: field.select(['inner', 'left', 'right', 'outer'], 'inner'),
  suffix: field.string({ default: '_right' }),
};

export const dfJoin = defineNode({
  type: 'df.join',
  version: 1,
  inputs: { left: port.any({ optional: true }), right: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()), count: port.number() },
  config: dfJoinConfig,
  run: (ports, ctx) =>
    frame(ctx, ports, dfJoinConfig, (inputs) => {
      const MAX_ROWS = 100000;
      const left = Array.isArray(inputs.left) ? inputs.left : [];
      const right = Array.isArray(inputs.right) ? inputs.right : [];
      const lk = String(inputs.leftKey || '').trim();
      const rk = String(inputs.rightKey || '').trim() || lk;
      const how = String(inputs.how || 'inner');
      const suffix = inputs.suffix === undefined || inputs.suffix === null ? '_right' : String(inputs.suffix);
      if (!lk) throw new NodeError('df-error', 'Set the key column to join on');

      const isObj = (r) => r !== null && typeof r === 'object' && !Array.isArray(r);
      const cols = (rows) => {
        const s = new Set();
        for (const r of rows) if (isObj(r)) for (const c of Object.keys(r)) s.add(c);
        return [...s];
      };
      const lCols = cols(left);
      const rCols = cols(right);
      const lSet = new Set(lCols);
      const sameKey = lk === rk;
      // A missing key never matches anything, not even another missing key.
      const keyOf = (r, k) => (isObj(r) && r[k] !== undefined && r[k] !== null ? JSON.stringify(r[k]) : null);

      const index = new Map();
      right.forEach((r, i) => {
        const k = keyOf(r, rk);
        if (k === null) return;
        if (!index.has(k)) index.set(k, []);
        index.get(k).push(i);
      });

      const merge = (l, r) => {
        const o = {};
        for (const c of lCols) o[c] = l && c in l ? l[c] : null;
        for (const c of rCols) {
          if (sameKey && c === rk) continue;
          const name = lSet.has(c) ? c + suffix : c;
          o[name] = r && c in r ? r[c] : null;
        }
        if (!l) o[lk] = r ? r[rk] : null;
        return o;
      };

      const out = [];
      const usedRight = new Set();
      for (const l of left) {
        const k = keyOf(l, lk);
        const hits = k === null ? undefined : index.get(k);
        if (hits && hits.length) {
          for (const i of hits) {
            usedRight.add(i);
            out.push(merge(l, right[i]));
            if (out.length > MAX_ROWS) throw new NodeError('df-error', 'Join result is over ' + MAX_ROWS + ' rows');
          }
        } else if (how === 'left' || how === 'outer') {
          out.push(merge(l, null));
          if (out.length > MAX_ROWS) throw new NodeError('df-error', 'Join result is over ' + MAX_ROWS + ' rows');
        }
      }
      if (how === 'right' || how === 'outer') {
        right.forEach((r, i) => {
          if (!usedRight.has(i)) out.push(merge(null, r));
        });
        if (out.length > MAX_ROWS) throw new NodeError('df-error', 'Join result is over ' + MAX_ROWS + ' rows');
      }
      return { out, count: out.length };
    }),
});
