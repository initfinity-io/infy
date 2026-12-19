// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, type Json, NodeError, port } from '@initfinity/node-api';

const MAX_EDITS = 64;
const MAX_PATH = 200;
const MAX_DEPTH = 16;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
const has = (o: object, k: string): boolean => Object.hasOwn(o, k);

type Box = { [key: string]: Json } | Json[];

/** `a.b[0].c` as segments. Throws `bad-path` for an empty path, one that is too long or deep, or one that names a prototype key. */
function segments(path: unknown): string[] {
  if (typeof path !== 'string' || path.length === 0 || path.length > MAX_PATH)
    throw new NodeError('bad-path', `A path must be 1 to ${MAX_PATH} characters.`);
  const parts = path.split(/[.[\]]+/).filter(Boolean);
  if (parts.length === 0 || parts.length > MAX_DEPTH)
    throw new NodeError('bad-path', `A path must have 1 to ${MAX_DEPTH} parts: "${path}".`);
  if (parts.some((p) => UNSAFE.has(p))) throw new NodeError('bad-path', `The path "${path}" names a reserved key.`);
  return parts;
}

const isBox = (v: unknown): v is Box => v !== null && typeof v === 'object';
const isIndex = (s: string): boolean => /^\d+$/.test(s);

function getAt(root: Json, parts: string[]): Json | undefined {
  let cur: Json | undefined = root;
  for (const p of parts) {
    if (!isBox(cur) || !has(cur, p)) return undefined;
    cur = (cur as { [k: string]: Json })[p];
  }
  return cur;
}

function setAt(root: Box, parts: string[], value: Json): void {
  let cur: Box = root;
  parts.slice(0, -1).forEach((p, i) => {
    let next = has(cur, p) ? (cur as { [k: string]: Json })[p] : undefined;
    if (!isBox(next)) {
      next = isIndex(parts[i + 1] as string) ? [] : {};
      (cur as { [k: string]: Json })[p] = next;
    }
    cur = next as Box;
  });
  (cur as { [k: string]: Json })[parts[parts.length - 1] as string] = value;
}

function removeAt(root: Box, parts: string[]): void {
  const parent = parts.length === 1 ? root : getAt(root, parts.slice(0, -1));
  const last = parts[parts.length - 1] as string;
  if (!isBox(parent) || !has(parent, last)) return;
  if (Array.isArray(parent) && isIndex(last)) parent.splice(Number(last), 1);
  else delete (parent as { [k: string]: Json })[last];
}

/**
 * Shapes an object with an ordered list of edits: `set` a path to a value (creating the objects on the way),
 * `remove` a path, `rename` a path to another path, or `keep` only the listed paths. The input is not changed.
 */
export const objectEdit = defineNode({
  type: 'object.edit',
  version: 1,
  inputs: { in: port.any({ optional: true }) },
  outputs: { out: port.object() },
  config: { edits: field.json({ default: [] }) },
  run: ({ in: input }, ctx) => {
    const edits = ctx.config.edits;
    if (!Array.isArray(edits) || edits.length > MAX_EDITS)
      throw new NodeError('bad-edits', `Edits must be a list of up to ${MAX_EDITS} entries.`);
    if (input !== undefined && input !== null && (typeof input !== 'object' || Array.isArray(input)))
      throw new NodeError('not-object', 'The input must be an object.');
    let doc = structuredClone((input ?? {}) as { [k: string]: Json }) as Box;
    for (const raw of edits) {
      const e = (raw ?? {}) as { op?: unknown; path?: unknown; value?: unknown; to?: unknown; paths?: unknown };
      switch (e.op) {
        case 'set':
          setAt(doc, segments(e.path), structuredClone((e.value ?? null) as Json));
          break;
        case 'remove':
          removeAt(doc, segments(e.path));
          break;
        case 'rename': {
          const from = segments(e.path);
          const found = getAt(doc, from);
          if (found === undefined) break;
          removeAt(doc, from);
          setAt(doc, segments(e.to), found);
          break;
        }
        case 'keep': {
          if (!Array.isArray(e.paths) || e.paths.length > MAX_EDITS)
            throw new NodeError('bad-edits', `"keep" needs a list of up to ${MAX_EDITS} paths.`);
          const kept: Box = {};
          for (const p of e.paths) {
            const parts = segments(p);
            const found = getAt(doc, parts);
            if (found !== undefined) setAt(kept, parts, found);
          }
          doc = kept;
          break;
        }
        default:
          throw new NodeError('bad-edits', `Unknown edit "${String(e.op)}": use set, remove, rename, or keep.`);
      }
    }
    return { out: doc as { [k: string]: Json } };
  },
});
