// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { type Json, NodeError } from '@initfinity/node-api';
import { columnOf, decode, encode, quote, type Sql, selectList, type TableInfo, tableInfo } from './table-schema.js';
import type { TableCondition, TableDb, TableFindRequest, TableFindResult, TableRow } from './table-types.js';

const MAX_FOUND = 10_000;
const MAX_CONDITIONS = 16;
const MAX_SORT = 4;
/** Kept under the engine's 2 MB limit for one output, which would replace the rows with a placeholder. */
const MAX_BYTES = 2_000_000;

const COMPARE: { [op: string]: string } = { gt: '>', gte: '>=', lt: '<', lte: '<=' };

/** One condition as SQL. Values are bound with a leading `+`, so the column's own type decides how they compare. */
function test(col: string, op: string, than: Json | undefined): Sql {
  const isText = `typeof(${col}) = 'text'`;
  const truthy = `(${col} IS NOT NULL AND NOT (typeof(${col}) IN ('integer', 'real') AND +${col} = 0) AND NOT (${isText} AND ${col} = ''))`;
  const value = encode(than);
  const compare = COMPARE[op];
  if (compare) return { sql: `${col} ${compare} +${value.sql}`, params: value.params };
  const text = encode(
    than === undefined || than === null ? '' : typeof than === 'string' ? than : JSON.stringify(than),
  );
  switch (op) {
    case 'truthy':
      return { sql: truthy, params: [] };
    case 'falsy':
      return { sql: `NOT ${truthy}`, params: [] };
    case 'nullish':
      return { sql: `${col} IS NULL`, params: [] };
    case 'eq':
      return { sql: `${col} IS +${value.sql}`, params: value.params };
    case 'neq':
      return { sql: `${col} IS NOT +${value.sql}`, params: value.params };
    // `instr` and `substr` mind case everywhere; LIKE does not.
    case 'contains':
      return { sql: `(${isText} AND instr(${col}, ?) > 0)`, params: text.params };
    case 'startsWith':
      return { sql: `(${isText} AND substr(${col}, 1, length(?)) = ?)`, params: [...text.params, ...text.params] };
    case 'endsWith':
      return text.params[0] === ''
        ? { sql: `(${isText})`, params: [] }
        : { sql: `(${isText} AND substr(${col}, -length(?)) = ?)`, params: [...text.params, ...text.params] };
    case 'matches':
      throw new NodeError(
        'bad-conditions',
        'SQLite has no regular expressions. Find the rows first, then filter them with std.array.filter.',
      );
    default:
      throw new NodeError('bad-conditions', `Unknown operator ${op}.`);
  }
}

function whereOf(info: TableInfo, req: TableFindRequest): Sql {
  const all: Sql[] = [];
  if (req.match !== undefined) {
    // Null is refused and not ignored: a lookup whose value went missing must not return the whole table.
    if (req.match === null || typeof req.match !== 'object' || Array.isArray(req.match))
      throw new NodeError('bad-conditions', 'The match input must be an object of columns and values.');
    for (const [name, v] of Object.entries(req.match)) all.push(test(quote(columnOf(info, name)), 'eq', v));
  }
  if (req.conditions.length > MAX_CONDITIONS)
    throw new NodeError('bad-conditions', `There can be at most ${MAX_CONDITIONS} conditions.`);
  const listed = req.conditions.map((c: TableCondition) => test(quote(columnOf(info, c.path)), c.op, c.than));
  if (listed.length > 0)
    all.push({
      sql: `(${listed.map((s) => s.sql).join(req.combine === 'any' ? ' OR ' : ' AND ')})`,
      params: listed.flatMap((s) => s.params),
    });
  return { sql: all.map((s) => s.sql).join(' AND '), params: all.flatMap((s) => s.params) };
}

const whole = (n: number, min: number, max: number, what: string): string => {
  if (!Number.isInteger(n) || n < min || n > max)
    throw new NodeError('bad-limit', `The ${what} must be a whole number from ${min} to ${max}.`);
  return String(n);
};

/** Reads the rows a request asks for. */
export function findRows(db: TableDb, req: TableFindRequest): TableFindResult {
  const limit = Number(whole(req.limit, 1, MAX_FOUND, 'limit'));
  const offset = whole(req.offset, 0, Number.MAX_SAFE_INTEGER, 'offset');
  const info = tableInfo(db, req.table);
  if (!info) throw new NodeError('no-table', `${req.file} has no table ${req.table}.`);
  const columns =
    req.columns.length > 0 ? [...new Set(req.columns.map((c) => columnOf(info, c)))] : [...info.columns.values()];
  if (req.sort.length > MAX_SORT) throw new NodeError('bad-sort', `Rows can be sorted by at most ${MAX_SORT} columns.`);
  // The row id, or the key without one, settles ties, so the same rows always come back in the same order.
  const table = quote(info.name);
  const order = [
    ...req.sort.map((s) => `${table}.${quote(columnOf(info, s.column))} ${s.dir === 'desc' ? 'DESC' : 'ASC'}`),
    ...(info.rowId ? [`${table}.${info.rowId}`] : info.primaryKey.map((c) => `${table}.${quote(c)}`)),
  ].join(', ');
  const where = whereOf(info, req);
  const found = db.all(
    `SELECT ${selectList(columns.map(quote))} FROM ${table}${where.sql ? ` WHERE ${where.sql}` : ''}${order ? ` ORDER BY ${order}` : ''} LIMIT ${limit + 1} OFFSET ${offset}`,
    where.params,
  );
  const rows: TableRow[] = found
    .slice(0, limit)
    .map((cells) => Object.fromEntries(columns.map((c, i) => [c, decode(cells[i])])));
  if (new TextEncoder().encode(JSON.stringify(rows)).length > MAX_BYTES)
    throw new NodeError('too-large', 'The rows are over 2 MB. Choose fewer columns, or a lower limit.');
  return { rows, more: found.length > limit };
}
