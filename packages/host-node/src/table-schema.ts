// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { type Json, NodeError } from '@initfinity/node-api';
import type { SqlCell, SqlParam, TableDb } from './table-types.js';

const MAX_NAME = 128;
const MAX_TEXT = 1024 * 1024;
export const MAX_COLUMNS = 200;

/** SQL text with the values it binds. */
export interface Sql {
  sql: string;
  params: SqlParam[];
}

/** Quotes a name for SQL. Callers check the name first. */
export const quote = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/**
 * A select list with a plain name for each part. Some engines give rows as objects, where a column called `2024` would
 * move to the front and two of the same name would become one.
 */
export const selectList = (parts: string[]): string => parts.map((p, i) => `${p} AS c${i}`).join(', ');

/** SQLite compares names without case, for ASCII letters only. */
export const fold = (name: string): string => name.replace(/[A-Z]/g, (c) => c.toLowerCase());

const CONTROL = /[\u0000-\u001f\u007f]/;

/** Fails for a name SQLite or a person could misread. */
export function checkName(name: string, what: 'table' | 'column'): void {
  const code = what === 'table' ? 'bad-table' : 'bad-column';
  if (name.trim() === '') throw new NodeError(code, `The ${what} name is empty.`);
  if (name.length > MAX_NAME) throw new NodeError(code, `A ${what} name is longer than ${MAX_NAME} characters.`);
  if (CONTROL.test(name)) throw new NodeError(code, `A ${what} name holds a control character.`);
  if (what === 'table' && fold(name).startsWith('sqlite_'))
    throw new NodeError(code, `The table name ${name} is reserved by SQLite.`);
}

/**
 * A value as SQL. The SQL states the type of a number, because engines disagree on how a bound JavaScript number is
 * stored: one makes `1` an integer, another makes it the real number `1.0`.
 */
export function encode(v: Json | undefined): Sql {
  if (v === undefined || v === null) return { sql: 'NULL', params: [] };
  if (typeof v === 'boolean') return { sql: 'CAST(? AS INTEGER)', params: [v ? '1' : '0'] };
  if (typeof v === 'number')
    return Number.isSafeInteger(v)
      ? { sql: 'CAST(? AS INTEGER)', params: [String(v === 0 ? 0 : v)] }
      : { sql: 'CAST(? AS REAL)', params: [v] };
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  if (text.length > MAX_TEXT) throw new NodeError('too-large', 'A value is longer than 1 MB of text.');
  return { sql: '?', params: [text] };
}

/** A stored value as SQL, exactly as it is, to find its own row again. */
export function literal(v: SqlCell | undefined): Sql {
  if (typeof v === 'bigint') return { sql: 'CAST(? AS INTEGER)', params: [String(v)] };
  if (typeof v === 'number') return { sql: 'CAST(? AS REAL)', params: [v] };
  if (v instanceof Uint8Array)
    return { sql: `x'${[...v].map((b) => b.toString(16).padStart(2, '0')).join('')}'`, params: [] };
  return v === undefined || v === null ? { sql: 'NULL', params: [] } : { sql: '?', params: [v] };
}

/** A stored value as JSON. Integers a JavaScript number cannot hold exactly become text; a blob becomes its size. */
export function decode(v: SqlCell | undefined): Json {
  if (v === undefined || v === null) return null;
  if (typeof v === 'bigint') {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : String(v);
  }
  if (v instanceof Uint8Array) return { blob: true, bytes: v.length };
  // SQLite can hold infinity, which JSON cannot.
  if (typeof v === 'number' && !Number.isFinite(v)) return String(v);
  return v;
}

/** The column type for the values seen, or none when they are mixed, so that no value is converted. */
export function columnType(values: Json[]): string {
  let type = '';
  for (const v of values) {
    if (v === null) continue;
    const t =
      typeof v === 'boolean'
        ? 'INTEGER'
        : typeof v === 'number'
          ? Number.isSafeInteger(v)
            ? 'INTEGER'
            : 'REAL'
          : 'TEXT';
    if (type === '' || type === t) type = t;
    else if (type !== 'TEXT' && t !== 'TEXT') type = 'REAL';
    else return '';
  }
  return type;
}

/** What the nodes need to know about a table that exists. */
export interface TableInfo {
  name: string;
  kind: string;
  /** Folded name to the name as stored. */
  columns: Map<string, string>;
  /** A name for the row id that no column hides, if the table has a row id. */
  rowId?: string;
  primaryKey: string[];
}

/** Reads a table's columns, or gives `undefined` when there is no such table. */
export function tableInfo(db: TableDb, table: string): TableInfo | undefined {
  const [found] = db.all(
    "SELECT name, type, wr FROM pragma_table_list WHERE schema = 'main' AND name = ? COLLATE NOCASE",
    [table],
  );
  if (!found) return undefined;
  const name = String(found[0]);
  const kind = String(found[1]);
  const columns = new Map<string, string>();
  const pk: [bigint, string][] = [];
  for (const [col, hidden, at] of db.all('SELECT name, hidden, pk FROM pragma_table_xinfo(?)', [name])) {
    if (Number(hidden) === 1) continue;
    columns.set(fold(String(col)), String(col));
    if (Number(at) > 0) pk.push([BigInt(at as bigint), String(col)]);
  }
  const rowId =
    kind === 'table' && Number(found[2]) === 0 ? ['rowid', '_rowid_', 'oid'].find((n) => !columns.has(n)) : undefined;
  return {
    name,
    kind,
    columns,
    ...(rowId ? { rowId } : {}),
    primaryKey: pk.sort((a, b) => Number(a[0] - b[0])).map(([, col]) => col),
  };
}

/** Whether SQLite itself keeps `key` unique, through the primary key or a full unique index on exactly those columns. */
export function isUnique(db: TableDb, info: TableInfo, key: string[]): boolean {
  const want = key.map(fold).sort().join('\n');
  const same = (cols: string[]): boolean => cols.map(fold).sort().join('\n') === want;
  if (same(info.primaryKey)) return true;
  return db
    .all('SELECT name FROM pragma_index_list(?) WHERE "unique" = 1 AND partial = 0', [info.name])
    .some(([index]) => same(db.all('SELECT name FROM pragma_index_info(?)', [String(index)]).map(([c]) => String(c))));
}

/** The stored name of a column, or a failure that names it. */
export function columnOf(info: TableInfo, name: string): string {
  const col = info.columns.get(fold(name));
  if (col === undefined) throw new NodeError('unknown-column', `The table ${info.name} has no column ${name}.`);
  return col;
}

/** Turns an error from a SQLite engine into a node error. Engines share SQLite's own wording, so the text decides. */
export function sqliteError(e: unknown, file: string): NodeError {
  if (e instanceof NodeError) return e;
  const text = e instanceof Error ? e.message : String(e);
  if (/database (table )?is locked|database schema is locked/i.test(text))
    return new NodeError('db-busy', `${file} is locked by another program.`, { retryable: true });
  if (/not a database|malformed/i.test(text))
    return new NodeError('not-a-database', `${file} is not a SQLite database, or it is damaged.`);
  if (/constraint failed|datatype mismatch/i.test(text)) return new NodeError('constraint', text);
  if (/unable to open/i.test(text)) return new NodeError('no-file', `${file} cannot be opened.`);
  return new NodeError('table-error', text);
}
