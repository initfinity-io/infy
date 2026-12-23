// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, type Json, NodeError, port } from '@initfinity/node-api';
import { readPath } from './data.js';

const MAX_ITEMS = 10_000;
type Obj = { [k: string]: Json };
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** JSON text with object keys in sorted order, so two objects with the same content compare equal whatever their key order. */
function stable(v: Json): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isObj(v))
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k] as Json)}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

/** The top-level fields of two objects that differ (one side lacks it, or the values differ), or `(value)` for two non-objects that differ. */
function changed(x: Json, y: Json, ignore: Set<string>): string[] {
  if (!isObj(x) || !isObj(y)) return stable(x) === stable(y) ? [] : ['(value)'];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(
    (f) =>
      !ignore.has(f) && (Object.hasOwn(x, f) !== Object.hasOwn(y, f) || stable(x[f] as Json) !== stable(y[f] as Json)),
  );
}

function indexBy(list: Json[], key: string, side: string): Map<string, Json> {
  const out = new Map<string, Json>();
  list.forEach((item, i) => {
    const k = readPath(item, key) as Json | undefined;
    if (k === undefined || k === null || typeof k === 'object')
      throw new NodeError('missing-key', `Item ${i} of ${side} has no text, number, or boolean at "${key}".`);
    const id = JSON.stringify(k);
    if (out.has(id)) throw new NodeError('duplicate-key', `The key ${id} appears more than once in ${side}.`);
    out.set(id, item);
  });
  return out;
}

/**
 * Compares two lists of objects by a key. `onlyA` and `onlyB` are the items whose key is in one list only; `same` holds
 * the items present in both with equal content; `different` holds `{ key, a, b, fields }` for those present in both that
 * differ, where `fields` names the top-level fields that do. `ignore` lists top-level fields to leave out of the comparison.
 * A missing or repeated key fails the node rather than guess which item was meant.
 */
export const datasetCompare = defineNode({
  type: 'dataset.compare',
  version: 1,
  inputs: { a: port.any({ optional: true }), b: port.any({ optional: true }) },
  outputs: {
    onlyA: port.array(port.any()),
    onlyB: port.array(port.any()),
    same: port.array(port.any()),
    different: port.array(port.any()),
  },
  config: {
    keyA: field.string({ default: 'id' }),
    keyB: field.string({ optional: true }),
    ignore: field.json({ default: [] }),
  },
  run: ({ a, b }, ctx) => {
    const A = Array.isArray(a) ? (a as Json[]) : [],
      B = Array.isArray(b) ? (b as Json[]) : [];
    if (A.length > MAX_ITEMS || B.length > MAX_ITEMS)
      throw new NodeError('too-many', `Each list may hold at most ${MAX_ITEMS} items.`);
    const keyA = String(ctx.config.keyA ?? 'id').trim() || 'id';
    const keyB = String(ctx.config.keyB ?? '').trim() || keyA;
    const ignoreRaw = ctx.config.ignore ?? [];
    if (!Array.isArray(ignoreRaw) || ignoreRaw.some((x) => typeof x !== 'string'))
      throw new NodeError('bad-ignore', '"ignore" must be a list of field names.');
    const ignore = new Set(ignoreRaw as string[]);
    const ia = indexBy(A, keyA, 'the first list'),
      ib = indexBy(B, keyB, 'the second list');
    const onlyA: Json[] = [],
      onlyB: Json[] = [],
      same: Json[] = [],
      different: Json[] = [];
    for (const [id, x] of ia) {
      const y = ib.get(id);
      if (y === undefined) {
        onlyA.push(x);
        continue;
      }
      const fields = changed(x, y, ignore);
      if (fields.length === 0) same.push(x);
      else different.push({ key: JSON.parse(id) as Json, a: x, b: y, fields: fields.sort() });
    }
    for (const [id, y] of ib) if (!ia.has(id)) onlyB.push(y);
    return { onlyA, onlyB, same, different };
  },
});
