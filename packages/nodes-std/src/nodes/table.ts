// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, type Json, NodeError, port } from '@initfinity/node-api';

type Row = { [column: string]: Json };
interface Target {
  file: string;
  table: string;
}
interface WriteRequest extends Target {
  rows: Json;
  create: boolean;
  newColumns: 'add' | 'ignore' | 'fail';
}
interface FindRequest extends Target {
  match?: Json;
  conditions: { path: string; op: string; than?: Json }[];
  combine: 'all' | 'any';
  columns: string[];
  sort: { column: string; dir: 'asc' | 'desc' }[];
  limit: number;
  offset: number;
}

type Missing = 'keep' | 'mark' | 'delete';

/** What the host provides behind `ctx.cap('table')`: tables in SQLite files, with the path check and the recorded call. */
export interface TableCapability {
  append(req: WriteRequest): Promise<{ count: number; ids: Json[] }>;
  upsert(
    req: WriteRequest & { key: string[]; missing: Missing; removedColumn: string; now: string },
  ): Promise<{ inserted: Row[]; updated: Row[]; removed: Row[]; unchanged: number; total: number }>;
  find(req: FindRequest): Promise<{ rows: Row[]; more: boolean }>;
}

declare module '@initfinity/node-api' {
  interface Capabilities {
    table: TableCapability;
  }
}

type Config = { [k: string]: unknown };

const MISSING = ['keep', 'mark', 'delete'] as const;
const REMOVED = 'removed_at';
const NEW_COLUMNS = ['add', 'ignore', 'fail'] as const;
const target = { file: field.string(), table: field.string() };
const writing = { create: field.boolean({ default: true }), newColumns: field.select(NEW_COLUMNS, 'add') };

const targetOf = (c: Config): Target => ({ file: String(c.file ?? ''), table: String(c.table ?? '') });
const writeOf = (c: Config, rows: Json): WriteRequest => ({
  ...targetOf(c),
  rows,
  create: c.create !== false,
  newColumns: NEW_COLUMNS.find((n) => n === c.newColumns) ?? 'add',
});

/** Names separated by commas. */
const names = (v: unknown): string[] =>
  String(v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const isObj = (v: unknown): v is { [k: string]: Json } => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A config list of objects, or a node error. An empty or missing one is an empty list. */
function list(v: unknown, what: string, code: string): { [k: string]: Json }[] {
  if (v === undefined || v === null || v === '') return [];
  if (!Array.isArray(v) || !v.every(isObj)) throw new NodeError(code, `The ${what} must be a list of objects.`);
  return v;
}

/**
 * Adds rows to a table in a SQLite file, and updates the ones whose `key` is already there. `rows` is an object or a
 * list of them, with column names as fields; only the fields a row has are written. `inserted` and `updated` hold the
 * rows that were new or did change, so a flow can act on just those. To keep a table equal to a source, give all rows of
 * the source in one call and set `missing`: a stored row that is not among them is then dated in `removedColumn`
 * (`mark`) or deleted, and its key is in `removed`. A call with no rows removes nothing.
 */
export const tableUpsert = defineNode({
  type: 'table.upsert',
  version: 1,
  needs: ['fs', 'cap:table'],
  inputs: { rows: port.any() },
  outputs: {
    inserted: port.array(port.any()),
    updated: port.array(port.any()),
    removed: port.array(port.any()),
    unchanged: port.number(),
    total: port.number(),
  },
  config: {
    ...target,
    key: field.string(),
    ...writing,
    missing: field.select(MISSING, 'keep'),
    removedColumn: field.string({ default: REMOVED }),
  },
  run: async ({ rows }, ctx) => {
    const c = ctx.config as Config;
    const missing = MISSING.find((m) => m === c.missing) ?? 'keep';
    return {
      ...(await ctx.cap('table').upsert({
        ...writeOf(c, (rows ?? null) as Json),
        key: names(c.key),
        missing,
        removedColumn: String(c.removedColumn || REMOVED),
        now: missing === 'mark' ? new Date(await ctx.now()).toISOString() : '',
      })),
    };
  },
});

/** Adds rows to a table in a SQLite file, always as new ones. Use `std.table.upsert` when a row must not repeat. */
export const tableAppend = defineNode({
  type: 'table.append',
  version: 1,
  needs: ['fs', 'cap:table'],
  inputs: { rows: port.any() },
  outputs: { count: port.number(), ids: port.array(port.any()) },
  config: { ...target, ...writing },
  run: async ({ rows }, ctx) => ({
    ...(await ctx.cap('table').append(writeOf(ctx.config as Config, (rows ?? null) as Json))),
  }),
});

/**
 * Reads rows from a table in a SQLite file. Each field of `match` must equal its value; `conditions` adds tests with the
 * operators of `std.switch`, other than `matches`. `more` is true when `limit` left rows out.
 */
export const tableFind = defineNode({
  type: 'table.find',
  version: 1,
  needs: ['fs', 'cap:table'],
  inputs: { match: port.any({ optional: true }) },
  outputs: { rows: port.array(port.any()), first: port.any(), count: port.number(), more: port.boolean() },
  config: {
    ...target,
    conditions: field.json({ default: [] }),
    combine: field.select(['all', 'any'], 'all'),
    columns: field.string({ default: '' }),
    sort: field.json({ default: [] }),
    limit: field.number({ default: 100 }),
    offset: field.number({ default: 0 }),
  },
  run: async ({ match }, ctx) => {
    const c = ctx.config as Config;
    const { rows, more } = await ctx.cap('table').find({
      ...targetOf(c),
      ...(match === undefined ? {} : { match: match as Json }),
      conditions: list(c.conditions, 'conditions', 'bad-conditions').map((x) => ({
        path: String(x.path ?? ''),
        op: String(x.op ?? ''),
        ...(x.than === undefined ? {} : { than: x.than }),
      })),
      combine: c.combine === 'any' ? 'any' : 'all',
      columns: names(c.columns),
      sort: list(c.sort, 'sort', 'bad-sort').map((x) => ({
        column: String(x.column ?? ''),
        dir: x.dir === 'desc' ? 'desc' : 'asc',
      })),
      limit: Number(c.limit ?? 100),
      offset: Number(c.offset ?? 0),
    });
    return { rows, first: rows[0] ?? null, count: rows.length, more };
  },
});
