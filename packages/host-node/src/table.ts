// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { type Json, NodeError } from '@initfinity/node-api';
import { findRows } from './table-find.js';
import {
  checkName,
  columnOf,
  columnType,
  decode,
  encode,
  fold,
  isUnique,
  literal,
  MAX_COLUMNS,
  quote,
  type Sql,
  selectList,
  sqliteError,
  type TableInfo,
  tableInfo,
} from './table-schema.js';
import type {
  TableAppendRequest,
  TableAppendResult,
  TableCapability,
  TableDb,
  TableDriver,
  TableRow,
  TableUpsertRequest,
  TableUpsertResult,
} from './table-types.js';

export type * from './table-types.js';

const MAX_ROWS = 10_000;

const isRow = (v: unknown): v is TableRow => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One object or a list of them, checked before anything is opened. */
function readRows(input: Json): TableRow[] {
  const rows = Array.isArray(input) ? input : [input];
  if (rows.length > MAX_ROWS) throw new NodeError('too-many', `One call can write at most ${MAX_ROWS} rows.`);
  rows.forEach((row, i) => {
    if (!isRow(row)) throw new NodeError('bad-rows', `Row ${i + 1} is not an object.`);
    const seen = new Set<string>();
    for (const name of Object.keys(row)) {
      checkName(name, 'column');
      if (seen.has(fold(name)))
        throw new NodeError('bad-column', `Row ${i + 1} has two fields named ${name} that differ only by case.`);
      seen.add(fold(name));
    }
    if (seen.size === 0) throw new NodeError('bad-rows', `Row ${i + 1} has no fields.`);
  });
  return rows as TableRow[];
}

/** Runs a step for one row, so a failure says which row it was. */
function atRow<T>(i: number, file: string, step: () => T): T {
  try {
    return step();
  } catch (e) {
    const err = sqliteError(e, file);
    throw new NodeError(err.code, `Row ${i + 1}: ${err.message}`, { retryable: err.retryable });
  }
}

/** Creates the table, or adds the columns it lacks, and gives the table as it then is. */
function prepare(db: TableDb, req: TableAppendRequest, rows: TableRow[], key: string[]): TableInfo {
  const existing = tableInfo(db, req.table);
  if (existing && existing.kind !== 'table')
    throw new NodeError('bad-table', `${existing.name} is a ${existing.kind}, so rows cannot be written to it.`);
  if (!existing && !req.create) throw new NodeError('no-table', `${req.file} has no table ${req.table}.`);
  if (existing && key.length > 0 && !isUnique(db, existing, key))
    throw new NodeError(
      'no-unique-key',
      `The table ${existing.name} does not keep ${key.join(', ')} unique. Add an index: CREATE UNIQUE INDEX ${quote(`${existing.name}_key`)} ON ${quote(existing.name)} (${key.map(quote).join(', ')});`,
    );

  const fresh = new Map<string, { name: string; values: Json[] }>();
  for (const row of rows)
    for (const [name, value] of Object.entries(row)) {
      const id = fold(name);
      if (existing?.columns.has(id)) continue;
      const entry = fresh.get(id) ?? { name, values: [] };
      entry.values.push(value);
      fresh.set(id, entry);
    }
  if (existing && (fresh.size === 0 || req.newColumns === 'ignore')) return existing;
  if (existing && req.newColumns === 'fail')
    throw new NodeError(
      'unknown-column',
      `The table ${existing.name} has no column ${[...fresh.values()].map((c) => c.name).join(', ')}.`,
    );
  if ((existing?.columns.size ?? 0) + fresh.size > MAX_COLUMNS)
    throw new NodeError('too-many', `The table ${req.table} would have more than ${MAX_COLUMNS} columns.`);

  const defs = [...fresh.values()].map((c) => `${quote(c.name)} ${columnType(c.values)}`.trimEnd());
  if (existing) for (const def of defs) db.all(`ALTER TABLE ${quote(existing.name)} ADD COLUMN ${def}`);
  else {
    // UNIQUE and not PRIMARY KEY: a single INTEGER primary key would refuse a text key that comes later.
    const unique = key.length > 0 ? [`UNIQUE (${key.map(quote).join(', ')})`] : [];
    db.all(`CREATE TABLE ${quote(req.table)} (${[...defs, ...unique].join(', ')})`);
  }
  const info = tableInfo(db, req.table);
  if (!info) throw new NodeError('table-error', `The table ${req.table} could not be created.`);
  return info;
}

/** The fields of a row that have a column, as SQL. */
function cells(info: TableInfo, row: TableRow): { col: string; value: Sql }[] {
  return Object.entries(row).flatMap(([name, value]) => {
    const col = info.columns.get(fold(name));
    return col === undefined ? [] : [{ col, value: encode(value) }];
  });
}

function insert(db: TableDb, info: TableInfo, row: TableRow): Json {
  const set = cells(info, row);
  if (set.length === 0) throw new NodeError('bad-rows', `No field is a column of the table ${info.name}.`);
  const sql = `INSERT INTO ${quote(info.name)} (${set.map((c) => quote(c.col)).join(', ')}) VALUES (${set.map((c) => c.value.sql).join(', ')})`;
  const params = set.flatMap((c) => c.value.params);
  db.all(sql, params);
  if (!info.rowId) return null;
  return decode(db.all('SELECT last_insert_rowid()')[0]?.[0]);
}

function append(db: TableDb, req: TableAppendRequest, rows: TableRow[]): TableAppendResult {
  const info = prepare(db, req, rows, []);
  const ids = rows.map((row, i) => atRow(i, req.file, () => insert(db, info, row)));
  return { count: rows.length, ids: info.rowId ? ids : [] };
}

function upsert(db: TableDb, req: TableUpsertRequest, rows: TableRow[], key: string[]): TableUpsertResult {
  const marks = req.missing === 'mark';
  // A row that is here is not missing, so a mark from an earlier call is cleared.
  const stored = marks ? rows.map((row) => ({ ...row, [req.removedColumn]: null })) : rows;
  const info = prepare(db, req, stored, key);
  const table = quote(info.name);
  const keyCols = key.map((k) => columnOf(info, k));
  const keySet = new Set(keyCols);
  const id = (r: unknown[] | undefined): string => JSON.stringify(r?.slice(1).map((c) => [typeof c, String(c)]));
  /** What became of each distinct key, by its stored value, so a key that repeats in one call is reported once. */
  const done = new Map<string, { kind: 'inserted' | 'updated' | 'unchanged'; row: TableRow }>();

  rows.forEach((row, i) => {
    atRow(i, req.file, () => {
      const values = stored[i] ?? row;
      const set = cells(info, values);
      const isKey = set.filter((c) => keySet.has(c.col));
      const rest = set.filter((c) => !keySet.has(c.col));
      const where = isKey.map((c) => `${quote(c.col)} = +${c.value.sql}`).join(' AND ');
      const whereParams = isKey.flatMap((c) => c.value.params);
      // Compared byte for byte, so a change of case is a change even in a column that ignores case.
      const same = rest.map((c) => `${quote(c.col)} IS +${c.value.sql} COLLATE BINARY`).join(' AND ') || '1';
      const look = `SELECT ${selectList([same, ...keyCols.map(quote)])} FROM ${table} WHERE ${where}`;
      const lookParams = [...rest.flatMap((c) => c.value.params), ...whereParams];

      const [found] = db.all(look, lookParams);
      if (!found) {
        insert(db, info, values);
        done.set(id(db.all(look, lookParams)[0]), { kind: 'inserted', row });
        return;
      }
      const changed = Number(found[0]) !== 1;
      if (changed)
        db.all(`UPDATE ${table} SET ${rest.map((c) => `${quote(c.col)} = ${c.value.sql}`).join(', ')} WHERE ${where}`, [
          ...rest.flatMap((c) => c.value.params),
          ...whereParams,
        ]);
      const before = done.get(id(found));
      if (!before) done.set(id(found), { kind: changed ? 'updated' : 'unchanged', row });
      else {
        if (changed && before.kind === 'unchanged') before.kind = 'updated';
        before.row = { ...before.row, ...row };
      }
    });
  });
  const removed: TableRow[] = [];
  if (req.missing !== 'keep') {
    const mark = marks ? quote(columnOf(info, req.removedColumn)) : '';
    // A row with an empty key was not saved by this node, so it is left alone.
    const known = keyCols.map((c) => `${quote(c)} IS NOT NULL`).join(' AND ');
    const gone = db
      .all(
        `SELECT ${selectList(['1', ...keyCols.map(quote)])} FROM ${table} WHERE ${known}${marks ? ` AND ${mark} IS NULL` : ''}`,
      )
      .filter((r) => !done.has(id(r)));
    for (const r of gone) {
      const at = keyCols.map((c, i) => ({ col: quote(c), value: literal(r[i + 1]) }));
      const where = at.map((c) => `${c.col} = +${c.value.sql}`).join(' AND ');
      const params = at.flatMap((c) => c.value.params);
      if (marks) db.all(`UPDATE ${table} SET ${mark} = ? WHERE ${where}`, [req.now, ...params]);
      else db.all(`DELETE FROM ${table} WHERE ${where}`, params);
      removed.push(Object.fromEntries(keyCols.map((c, i) => [c, decode(r[i + 1])])));
    }
  }
  const of = (kind: string) => [...done.values()].filter((d) => d.kind === kind).map((d) => d.row);
  return {
    inserted: of('inserted'),
    updated: of('updated'),
    removed,
    unchanged: of('unchanged').length,
    total: rows.length,
  };
}

/** Every row needs a value for every key column: SQLite treats empty keys as different, so they would pile up. */
function checkKey(rows: TableRow[], key: string[]): void {
  if (key.length === 0) throw new NodeError('missing-key', 'The node needs a key column.');
  for (const k of key) checkName(k, 'column');
  if (new Set(key.map(fold)).size !== key.length) throw new NodeError('bad-column', 'The key names a column twice.');
  rows.forEach((row, i) => {
    const has = new Set(
      Object.entries(row)
        .filter(([, v]) => v !== null)
        .map(([name]) => fold(name)),
    );
    const missing = key.filter((k) => !has.has(fold(k)));
    if (missing.length > 0)
      throw new NodeError('missing-key', `Row ${i + 1} has no value for the key ${missing.join(', ')}.`);
  });
}

/** The mark is this node's own column: a row that brings the same field, or a key on it, would fight over it. */
function checkMark(rows: TableRow[], req: TableUpsertRequest): void {
  checkName(req.removedColumn, 'column');
  const mark = fold(req.removedColumn);
  if ([...req.key, ...rows.flatMap((r) => Object.keys(r))].some((n) => fold(n) === mark))
    throw new NodeError(
      'bad-column',
      `The rows already have a field ${req.removedColumn}. Name another column for the removal date.`,
    );
}

/**
 * The table operations over a host's SQLite driver. Every host shares this code, so a flow stores and finds the same
 * values wherever it runs.
 */
export function tableOperations(driver: TableDriver): TableCapability {
  const open = async <T>(
    file: string,
    o: { mode: 'read' | 'write'; create: boolean },
    fn: (db: TableDb) => T,
  ): Promise<T> => {
    try {
      return await driver.transaction(file, o, fn);
    } catch (e) {
      throw sqliteError(e, file);
    }
  };
  return {
    async append(req) {
      checkName(req.table, 'table');
      const rows = readRows(req.rows);
      if (rows.length === 0) return { count: 0, ids: [] };
      return open(req.file, { mode: 'write', create: req.create }, (db) => append(db, req, rows));
    },
    async upsert(req) {
      checkName(req.table, 'table');
      const rows = readRows(req.rows);
      checkKey(rows, req.key);
      if (req.missing === 'mark') checkMark(rows, req);
      if (rows.length === 0) return { inserted: [], updated: [], removed: [], unchanged: 0, total: 0 };
      return open(req.file, { mode: 'write', create: req.create }, (db) => upsert(db, req, rows, req.key));
    },
    async find(req) {
      checkName(req.table, 'table');
      return open(req.file, { mode: 'read', create: false }, (db) => findRows(db, req));
    },
  };
}
