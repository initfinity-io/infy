// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, type Json, NodeError, port } from '@initfinity/node-api';
import { readPath } from './data.js';

const MAX_OUT = 10_000;
type Obj = { [k: string]: Json };
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
/** Two items as one: objects merge with `b` winning, anything else is wrapped so nothing is lost. */
const fuse = (a: Json | undefined, b: Json | undefined): Json =>
  isObj(a) && isObj(b)
    ? { ...a, ...b }
    : isObj(a) && b === undefined
      ? a
      : isObj(b) && a === undefined
        ? b
        : [a ?? null, b ?? null];
const cap = (out: Json[]): Json[] => {
  if (out.length > MAX_OUT) throw new NodeError('too-many', `The result would pass ${MAX_OUT} items.`);
  return out;
};

/**
 * Combines two lists. `append` puts `b` after `a`. `position` pairs the items at the same index. `key` joins
 * items whose field `keyA` in `a` equals `keyB` in `b` (`inner` keeps matches, `left` keeps all of `a`, `outer` keeps both).
 * `cross` pairs every item of `a` with every item of `b`. Pairs of objects merge, with `b` winning.
 */
export const arrayMerge = defineNode({
  type: 'array.merge',
  version: 1,
  inputs: { a: port.any({ optional: true }), b: port.any({ optional: true }) },
  outputs: { out: port.array(port.any()) },
  config: {
    mode: field.select(['append', 'position', 'key', 'cross'], 'append'),
    keyA: field.string({ optional: true }),
    keyB: field.string({ optional: true }),
    join: field.select(['inner', 'left', 'outer'], 'inner'),
  },
  run: ({ a, b }, ctx) => {
    const A = list(a),
      B = list(b);
    const mode = String(ctx.config.mode ?? 'append');
    if (mode === 'append') return { out: cap([...A, ...B]) };
    if (mode === 'position') {
      const n = Math.max(A.length, B.length);
      return { out: cap(Array.from({ length: n }, (_, i) => fuse(A[i], B[i]))) };
    }
    if (mode === 'cross') {
      if (A.length * B.length > MAX_OUT) throw new NodeError('too-many', `The result would pass ${MAX_OUT} items.`);
      return { out: A.flatMap((x) => B.map((y) => fuse(x, y))) };
    }
    if (mode !== 'key') throw new NodeError('bad-mode', `Unknown mode ${mode}.`);
    const kA = String(ctx.config.keyA ?? '').trim(),
      kB = String(ctx.config.keyB ?? kA).trim() || kA;
    if (!kA) throw new NodeError('no-key', 'Joining by key needs a key for the first list.');
    const join = String(ctx.config.join ?? 'inner');
    const id = (item: Json, k: string): string => JSON.stringify(readPath(item, k) ?? null);
    const index = new Map<string, Json[]>();
    for (const y of B) {
      const k = id(y, kB);
      index.set(k, [...(index.get(k) ?? []), y]);
    }
    const used = new Set<Json>();
    const out: Json[] = [];
    for (const x of A) {
      const hits = readPath(x, kA) === undefined ? [] : (index.get(id(x, kA)) ?? []);
      for (const y of hits) {
        used.add(y);
        out.push(fuse(x, y));
      }
      if (hits.length === 0 && join !== 'inner') out.push(x);
    }
    if (join === 'outer') for (const y of B) if (!used.has(y)) out.push(y);
    return { out: cap(out) };
  },
});
