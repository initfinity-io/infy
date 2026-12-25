// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Json } from '@initfinity/node-api';

/** A row as a flow sees it: column names to values. */
export type TableRow = { [column: string]: Json };

/** Where a table lives. */
export interface TableTarget {
  file: string;
  table: string;
}

/** What to do with a field that the table has no column for. */
export type NewColumns = 'add' | 'ignore' | 'fail';

/**
 * What to do with a stored row whose key is not among the rows of the call: leave it, note when it went missing, or
 * delete it. A call with no rows never touches one, so a source that answered with nothing cannot empty a table.
 */
export type MissingRows = 'keep' | 'mark' | 'delete';

/** Rows to add to a table. */
export interface TableAppendRequest extends TableTarget {
  rows: Json;
  /** Create the file and the table when they are missing. */
  create: boolean;
  newColumns: NewColumns;
}

/** Rows to add or, when `key` already exists, to update. */
export interface TableUpsertRequest extends TableAppendRequest {
  key: string[];
  missing: MissingRows;
  /** With `mark`: the column that holds when a row went missing, and the time to write. */
  removedColumn: string;
  now: string;
}

/** One test of a column, with an operator from `std.switch`. */
export interface TableCondition {
  path: string;
  op: string;
  than?: Json;
}

/** Which rows to read, and how many. */
export interface TableFindRequest extends TableTarget {
  /** Each field must equal the value. Joined to `conditions` by AND. */
  match?: Json;
  conditions: TableCondition[];
  combine: 'all' | 'any';
  columns: string[];
  sort: { column: string; dir: 'asc' | 'desc' }[];
  limit: number;
  offset: number;
}

/** The rows an append added. */
export interface TableAppendResult {
  count: number;
  ids: Json[];
}

/** What an upsert did with each distinct key. */
export interface TableUpsertResult {
  inserted: TableRow[];
  updated: TableRow[];
  /** The keys of the rows that were marked or deleted because the call did not have them. */
  removed: TableRow[];
  unchanged: number;
  total: number;
}

/** The rows a find read, and whether the limit cut them short. */
export interface TableFindResult {
  rows: TableRow[];
  more: boolean;
}

/** What `ctx.cap('table')` gives a node. No call takes SQL text. */
export interface TableCapability {
  append(req: TableAppendRequest): Promise<TableAppendResult>;
  upsert(req: TableUpsertRequest): Promise<TableUpsertResult>;
  find(req: TableFindRequest): Promise<TableFindResult>;
}

/** A value bound to a statement. Whole numbers are bound as text; the SQL casts them. */
export type SqlParam = string | number;
/** A value read from a statement. Integers must arrive as `bigint`. */
export type SqlCell = string | number | bigint | null | Uint8Array;

/** An open SQLite database inside a transaction. `all` gives each row as a list of cells in column order. */
export interface TableDb {
  all(sql: string, params?: SqlParam[]): SqlCell[][];
}

/** What a host supplies to make the table nodes work: one SQLite engine and a place to keep files. */
export interface TableDriver {
  /**
   * Opens `file` and runs `fn` in one transaction, which commits when `fn` returns and rolls back when it throws.
   * With `create`, a missing file is made; without it, a missing file fails with `no-file`.
   */
  transaction<T>(file: string, o: { mode: 'read' | 'write'; create: boolean }, fn: (db: TableDb) => T): Promise<T>;
}
