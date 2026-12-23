// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, type Json, NodeError, port } from '@initfinity/node-api';
import { readPath } from './data.js';
import { CONDITION_OPS, holds } from './ops.js';

/** A config value, or the field's default when the flow leaves it out. */
const cfg = (v: unknown, def: string): string => (v === undefined || v === null ? def : String(v));
const isObj = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);

const MAX_CONDITIONS = 16;

/** The conditions in `config.conditions`, or `undefined` when the list is not usable. */
function parseConditions(raw: unknown): { path: string; op: string; than?: unknown }[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_CONDITIONS) return undefined;
  const out: { path: string; op: string; than?: unknown }[] = [];
  for (const c of raw) {
    if (!isObj(c) || typeof c.op !== 'string' || !(CONDITION_OPS as readonly string[]).includes(c.op)) return undefined;
    if (c.path !== undefined && typeof c.path !== 'string') return undefined;
    out.push({ path: String(c.path ?? ''), op: c.op, than: c.than });
  }
  return out;
}

/**
 * Keeps the items that pass `conditions` (all of them, or any, by `match`). Each condition tests the field at `path`
 * (the whole item when empty) with an operator from Switch. With no conditions, it keeps the objects whose `property`
 * equals `value`, compared as text, as version 1 did.
 */
export const arrayFilter = defineNode({
  type: 'array.filter',
  version: 2,
  inputs: { in: port.any() },
  outputs: { out: port.array(port.any()) },
  config: {
    property: field.string({ default: 'active' }),
    value: field.string({ default: 'true' }),
    conditions: field.json({ default: [] }),
    match: field.select(['all', 'any'], 'all'),
  },
  migrate: { 1: (config) => ({ ...config, conditions: [], match: 'all' }) },
  run: ({ in: input }, ctx) => {
    const items = Array.isArray(input) ? input : [];
    const raw = ctx.config.conditions;
    if (Array.isArray(raw) && raw.length > 0) {
      const conds = parseConditions(raw);
      if (!conds) throw new NodeError('bad-conditions', 'The conditions are not a valid list.');
      const any = cfg(ctx.config.match, 'all') === 'any';
      const pass = (item: unknown): boolean => {
        const test = (c: { path: string; op: string; than?: unknown }): boolean =>
          holds(c.op, c.path ? readPath(item as Json, c.path) : item, c.than);
        return any ? conds.some(test) : conds.every(test);
      };
      return { out: items.filter(pass) as Json[] };
    }
    const prop = cfg(ctx.config.property, 'active'),
      target = cfg(ctx.config.value, 'true');
    return {
      out: items.filter((item) => !!item && String((item as { [k: string]: unknown })[prop]) === target) as Json[],
    };
  },
});
