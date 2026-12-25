// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Json } from '@initfinity/node-api';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { type SqlCell, type SqlParam, type TableDriver, type TableFindRequest, tableOperations } from './table.js';
import { nodeTables } from './table-node.js';

interface SqlJsDb {
  prepare(sql: string): {
    bind(p: SqlParam[]): void;
    step(): boolean;
    get(p: null, o: { useBigInt: boolean }): SqlCell[];
    free(): void;
  };
  exec(sql: string): void;
  export(): Uint8Array;
  close(): void;
}
const SQL = (await createRequire(import.meta.url)('sql.js')()) as { Database: new (b?: Uint8Array) => SqlJsDb };

/** The engine browsers use, over real files, to prove that both engines behave alike. */
const sqlJsTables = (): TableDriver => ({
  async transaction(file, o, fn) {
    if (!existsSync(file) && !o.create) throw Object.assign(new Error('unable to open database file'));
    const db = new SQL.Database(existsSync(file) ? readFileSync(file) : undefined);
    try {
      db.exec('BEGIN');
      const out = fn({
        all(sql, params = []) {
          const s = db.prepare(sql);
          try {
            s.bind(params);
            const rows: SqlCell[][] = [];
            while (s.step()) rows.push(s.get(null, { useBigInt: true }));
            return rows;
          } finally {
            s.free();
          }
        },
      });
      db.exec('COMMIT');
      if (o.mode === 'write') writeFileSync(file, db.export());
      return out;
    } finally {
      db.close();
    }
  },
});

const dir = mkdtempSync(join(tmpdir(), 'infy-tables-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;

describe.each([
  ['node:sqlite', nodeTables],
  ['sql.js', sqlJsTables],
])('table operations on %s', (_name, driver) => {
  const t = tableOperations(driver());
  let file = '';
  beforeEach(() => {
    file = join(dir, `t${n++}.sqlite`);
  });
  const sql = (text: string) => {
    const db = new DatabaseSync(file);
    db.exec(text);
    db.close();
  };
  const upsert = (rows: Json, key = ['id'], o: object = {}) =>
    t.upsert({
      file,
      table: 't',
      rows,
      key,
      create: true,
      newColumns: 'add',
      missing: 'keep',
      removedColumn: 'removed_at',
      now: 'T1',
      ...o,
    });
  const append = (rows: Json, o: object = {}) =>
    t.append({ file, table: 't', rows, create: true, newColumns: 'add', ...o });
  const find = (o: Partial<TableFindRequest> = {}) =>
    t.find({ file, table: 't', conditions: [], combine: 'all', columns: [], sort: [], limit: 100, offset: 0, ...o });
  const code = async (p: Promise<unknown>) =>
    p.then(
      () => 'no error',
      (e: { code: string }) => e.code,
    );

  it('creates the table, then tells new, changed, and unchanged rows apart', async () => {
    expect(
      await upsert([
        { id: 1, name: 'Ada' },
        { id: 2, name: 'Bo' },
      ]),
    ).toMatchObject({ inserted: [{ id: 1 }, { id: 2 }], updated: [], unchanged: 0, total: 2 });
    expect(
      await upsert([
        { id: 1, name: 'Ada' },
        { id: 2, name: 'Bea' },
        { id: 3, name: 'Cy' },
      ]),
    ).toEqual({
      inserted: [{ id: 3, name: 'Cy' }],
      updated: [{ id: 2, name: 'Bea' }],
      removed: [],
      unchanged: 1,
      total: 3,
    });
    expect((await find()).rows.map((r) => r.name)).toEqual(['Ada', 'Bea', 'Cy']);
  });

  it('deletes rows the call does not have, only when asked, and never for an empty call', async () => {
    await upsert([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect((await upsert([{ id: 1 }])).removed).toEqual([]);
    expect((await upsert([], ['id'], { missing: 'delete' })).removed).toEqual([]);
    expect((await find()).rows).toHaveLength(3);
    expect(await upsert([{ id: 2 }, { id: 4 }], ['id'], { missing: 'delete' })).toMatchObject({
      inserted: [{ id: 4 }],
      removed: [{ id: 1 }, { id: 3 }],
      unchanged: 1,
    });
    expect((await find()).rows).toEqual([{ id: 2 }, { id: 4 }]);
  });

  it('marks a missing row once, and clears the mark when it is back', async () => {
    const mark = (rows: Json, now: string) => upsert(rows, ['id'], { missing: 'mark', now });
    await upsert([{ id: 1 }, { id: 2 }]);
    expect(await mark([{ id: 1 }], 'T1')).toMatchObject({ removed: [{ id: 2 }], updated: [], unchanged: 1 });
    expect((await mark([{ id: 1 }], 'T2')).removed).toEqual([]);
    expect((await find()).rows).toEqual([
      { id: 1, removed_at: null },
      { id: 2, removed_at: 'T1' },
    ]);
    expect(await mark([{ id: 1 }, { id: 2 }], 'T3')).toMatchObject({ removed: [], updated: [{ id: 2 }] });
    expect((await find({ match: { id: 2 } })).rows[0]?.removed_at).toBeNull();
    expect(await code(mark([{ id: 1, Removed_At: 'x' }], 'T4'))).toBe('bad-column');
    expect(await code(upsert([{ id: 1 }], ['id'], { missing: 'mark', removedColumn: '' }))).toBe('bad-column');
  });

  it('removes by any kind of key, leaves rows with an empty key, and undoes all of it on a failure', async () => {
    sql(`CREATE TABLE t (a, b TEXT COLLATE NOCASE, UNIQUE (a, b));
      INSERT INTO t VALUES (9007199254740993, 'x'), (1.5, 'x'), ('it''s', 'x'), (x'00ff', 'x'), (NULL, 'x'), (1, 'KEEP');`);
    const r = await upsert([{ a: 1, b: 'keep' }], ['a', 'b'], { missing: 'delete' });
    expect(r.removed.map((x) => x.a)).toEqual(
      expect.arrayContaining(['9007199254740993', 1.5, "it's", { blob: true, bytes: 2 }]),
    );
    expect(r.removed).toHaveLength(4);
    expect((await find()).rows).toEqual(
      expect.arrayContaining([
        { a: null, b: 'x' },
        { a: 1, b: 'KEEP' },
      ]),
    );
    expect((await find()).rows).toHaveLength(2);

    file = join(dir, `t${n++}.sqlite`);
    sql(`CREATE TABLE t (id INTEGER PRIMARY KEY); INSERT INTO t VALUES (1), (2);
      CREATE TRIGGER no BEFORE DELETE ON t BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: no'); END;`);
    expect(await code(upsert([{ id: 3 }], ['id'], { missing: 'delete' }))).toBe('constraint');
    expect((await find()).rows).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it('writes only the fields a row has, and null clears one', async () => {
    await upsert({ id: 1, a: 'x', b: 'y' });
    await upsert({ id: 1, b: null });
    expect((await find()).rows).toEqual([{ id: 1, a: 'x', b: null }]);
  });

  it('stores and reads each kind of value the same way on both engines', async () => {
    const values: Json[] = [
      1,
      0,
      -5,
      3e9,
      Number.MAX_SAFE_INTEGER,
      1.5,
      0.1,
      1e300,
      2 ** 60,
      'x',
      '',
      '007',
      '1.0',
      'é🙂',
      true,
      false,
      { a: [1] },
    ];
    file = join(dir, `t${n++}.sqlite`);
    sql('CREATE TABLE t (k INTEGER, i INTEGER, r REAL, x TEXT, u)');
    await append(values.map((v, k) => ({ k, i: v, r: v, x: v, u: v })));
    const { rows } = await find();
    expect(rows.map((r) => r.u)).toEqual(
      values.map((v) => (typeof v === 'boolean' ? Number(v) : typeof v === 'object' ? JSON.stringify(v) : v)),
    );
    expect(rows[0]).toEqual({ k: 0, i: 1, r: 1, x: '1', u: 1 });
    for (const [k, v] of values.entries())
      for (const c of ['i', 'r', 'x', 'u'])
        expect(
          (await find({ match: { [c]: v } })).rows.map((r) => r.k),
          `${c} = ${JSON.stringify(v)}`,
        ).toContain(k);
    // Written again, nothing has changed.
    sql('CREATE UNIQUE INDEX tk ON t (k)');
    expect(
      (
        await upsert(
          values.map((v, k) => ({ k, i: v, r: v, x: v, u: v })),
          ['k'],
        )
      ).unchanged,
    ).toBe(values.length);
  });

  it('gives large integers as text and blobs by size', async () => {
    sql("CREATE TABLE t (a, b, c); INSERT INTO t VALUES (9223372036854775807, x'010203', 9e999)");
    expect((await find()).rows).toEqual([{ a: '9223372036854775807', b: { blob: true, bytes: 3 }, c: 'Infinity' }]);
  });

  it('picks column types that do not convert values', async () => {
    await append([
      { i: 1, r: 1, t: 'a', m: 5, z: null },
      { i: 2, r: 1.5, t: 'b', m: '007', z: null },
    ]);
    const db = new DatabaseSync(file);
    const types = db.prepare("SELECT name, type FROM pragma_table_info('t')").all();
    db.close();
    expect(types.map((c) => `${c.name}:${c.type}`)).toEqual(['i:INTEGER', 'r:REAL', 't:TEXT', 'm:', 'z:']);
    expect((await find()).rows[1]).toMatchObject({ m: '007' });
  });

  it('takes a text key after a number key', async () => {
    await upsert({ id: 1 });
    expect((await upsert({ id: 'abc' })).inserted).toHaveLength(1);
  });

  it('saves nothing when one row fails, and says which', async () => {
    sql('CREATE TABLE t (id INTEGER UNIQUE, n INTEGER CHECK (n < 10))');
    const p = upsert([
      { id: 1, n: 1 },
      { id: 2, n: 2 },
      { id: 3, n: 99 },
      { id: 4, n: 4 },
    ]);
    await expect(p).rejects.toMatchObject({ code: 'constraint', message: expect.stringMatching(/^Row 3: /) });
    await expect(p).rejects.not.toThrow(/99/);
    expect((await find()).rows).toEqual([]);
  });

  it('reports a key that repeats in one call once, with the last values', async () => {
    const r = await upsert([
      { id: 1, a: 1 },
      { id: 1, a: 2, b: 3 },
    ]);
    expect(r).toEqual({ inserted: [{ id: 1, a: 2, b: 3 }], updated: [], removed: [], unchanged: 0, total: 2 });
    expect(
      (
        await upsert([
          { id: 1, a: 2 },
          { id: 1, a: 5 },
        ])
      ).updated,
    ).toEqual([{ id: 1, a: 5 }]);
  });

  it('refuses a row with no key, and a table that does not keep the key unique', async () => {
    expect(await code(upsert([{ id: 1 }, { id: null }]))).toBe('missing-key');
    expect(await code(upsert([{ x: 1 }]))).toBe('missing-key');
    expect(await code(upsert([{ id: 1 }], []))).toBe('missing-key');
    expect(existsSync(file)).toBe(false);
    sql('CREATE TABLE t (id, name)');
    await expect(upsert({ id: 1 })).rejects.toMatchObject({
      code: 'no-unique-key',
      message: expect.stringContaining('CREATE UNIQUE INDEX "t_key" ON "t" ("id")'),
    });
    sql('CREATE UNIQUE INDEX p ON t (id) WHERE id > 5');
    expect(await code(upsert({ id: 1 }))).toBe('no-unique-key');
    sql('CREATE UNIQUE INDEX "t_key" ON "t" ("id")');
    expect((await upsert({ id: 1 })).inserted).toHaveLength(1);
  });

  it('works with a compound key, a primary key, and a table without row ids', async () => {
    await upsert({ a: 1, b: 1, v: 1 }, ['a', 'b']);
    const r = await upsert(
      [
        { a: 1, b: 2, v: 1 },
        { a: 1, b: 1, v: 9 },
      ],
      ['b', 'a'],
    );
    expect([r.inserted.length, r.updated.length]).toEqual([1, 1]);
    sql('CREATE TABLE w (k TEXT PRIMARY KEY, v) WITHOUT ROWID');
    expect((await append([{ k: 'b' }, { k: 'a' }], { table: 'w' })).ids).toEqual([]);
    expect((await upsert({ k: 'a', v: 1 }, ['k'], { table: 'w' })).updated).toHaveLength(1);
    expect((await find({ table: 'w' })).rows.map((x) => x.k)).toEqual(['a', 'b']);
  });

  it('adds, ignores, or refuses a new column', async () => {
    await upsert({ id: 1 });
    expect(await code(upsert({ id: 2, extra: 'x' }, ['id'], { newColumns: 'fail' }))).toBe('unknown-column');
    await upsert({ id: 2, extra: 'x' }, ['id'], { newColumns: 'ignore' });
    expect((await find()).rows).toEqual([{ id: 1 }, { id: 2 }]);
    await upsert({ id: 2, extra: 'x' });
    expect((await find()).rows).toEqual([
      { id: 1, extra: null },
      { id: 2, extra: 'x' },
    ]);
    const wide = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`c${i}`, 1]));
    expect(await code(upsert({ id: 3, ...wide }))).toBe('too-many');
  });

  it('treats hostile names as names', async () => {
    const bad = 'a"); DROP TABLE t; --';
    await append({ id: 1, [bad]: 'v', 'two words': 2, rowid: 7, c0: 'alias' });
    expect((await find({ match: { [bad]: 'v' }, sort: [{ column: 'c0', dir: 'desc' }] })).rows).toEqual([
      { id: 1, [bad]: 'v', 'two words': 2, rowid: 7, c0: 'alias' },
    ]);
    expect(await code(append({ a: 1, A: 2 }))).toBe('bad-column');
    expect(await code(append({ 'a\nb': 1 }))).toBe('bad-column');
    expect(await code(append({ '': 1 }))).toBe('bad-column');
    for (const table of ['sqlite_master', 'SQLITE_x', '', 'a\u0000b'])
      expect(await code(append({ a: 1 }, { table })), table).toBe('bad-table');
    expect(await code(find({ match: { nope: 1 } }))).toBe('unknown-column');
    expect(await code(find({ sort: [{ column: 'nope', dir: 'asc' }] }))).toBe('unknown-column');
    await append({ ID: 5 });
    expect((await find({ columns: ['Id'] })).rows).toEqual([{ id: 1 }, { id: 5 }]);
  });

  it('keeps columns with number names in place', async () => {
    await upsert({ z: 'k', 2024: 'a', 1: 'b' }, ['z']);
    expect((await find({ columns: ['z', '2024', '1'] })).rows).toEqual([{ z: 'k', 2024: 'a', 1: 'b' }]);
    expect(await upsert({ z: 'k', 2024: 'a', 1: 'c' }, ['1', 'z']).catch((e) => e.code)).toBe('no-unique-key');
    expect((await upsert({ z: 'k', 2024: 'a', 1: 'b' }, ['z'])).unchanged).toBe(1);
  });

  it('finds with each operator', async () => {
    sql('CREATE TABLE t (id INTEGER, s TEXT, n INTEGER)');
    await append([
      { id: 1, s: 'Apple pie', n: 10 },
      { id: 2, s: 'apple', n: 9 },
      { id: 3, s: '', n: 0 },
      { id: 4, s: null, n: null },
      { id: 5, s: '100%_x', n: -1 },
    ]);
    const ids = async (path: string, op: string, than?: Json) =>
      (await find({ conditions: [{ path, op, ...(than === undefined ? {} : { than }) }] })).rows.map((r) => r.id);
    expect(await ids('n', 'truthy')).toEqual([1, 2, 5]);
    expect(await ids('n', 'falsy')).toEqual([3, 4]);
    expect(await ids('s', 'truthy')).toEqual([1, 2, 5]);
    expect(await ids('s', 'falsy')).toEqual([3, 4]);
    expect(await ids('s', 'nullish')).toEqual([4]);
    expect(await ids('n', 'eq', 10)).toEqual([1]);
    expect(await ids('n', 'eq', '10')).toEqual([1]);
    expect(await ids('n', 'eq', null)).toEqual([4]);
    expect(await ids('n', 'neq', 10)).toEqual([2, 3, 4, 5]);
    expect(await ids('n', 'neq', null)).toEqual([1, 2, 3, 5]);
    expect(await ids('n', 'gt', 0)).toEqual([1, 2]);
    expect(await ids('n', 'gte', 0)).toEqual([1, 2, 3]);
    expect(await ids('n', 'lt', 0)).toEqual([5]);
    expect(await ids('n', 'lte', 0)).toEqual([3, 5]);
    expect(await ids('s', 'contains', 'pple')).toEqual([1, 2]);
    expect(await ids('s', 'contains', '%_')).toEqual([5]);
    expect(await ids('s', 'contains', '')).toEqual([1, 2, 3, 5]);
    expect(await ids('s', 'startsWith', 'App')).toEqual([1]);
    expect(await ids('s', 'endsWith', 'pie')).toEqual([1]);
    expect(await ids('s', 'endsWith', '')).toEqual([1, 2, 3, 5]);
    expect(await ids('s', 'endsWith', 'a longer text than any')).toEqual([]);
    expect(await code(ids('s', 'matches', 'a.*'))).toBe('bad-conditions');
    expect(await code(ids('s', 'nope'))).toBe('bad-conditions');
    const two = [
      { path: 'n', op: 'eq', than: 10 },
      { path: 'n', op: 'eq', than: 9 },
    ];
    expect((await find({ conditions: two })).rows).toEqual([]);
    expect((await find({ conditions: two, combine: 'any' })).rows.map((r) => r.id)).toEqual([1, 2]);
    expect((await find({ conditions: two, combine: 'any', match: { id: 2 } })).rows.map((r) => r.id)).toEqual([2]);
    expect((await find({ match: { s: null } })).rows.map((r) => r.id)).toEqual([4]);
    expect(await code(find({ match: null }))).toBe('bad-conditions');
    expect(await code(find({ match: ['a'] }))).toBe('bad-conditions');
  });

  it('sorts, pages, and says when rows were left out', async () => {
    await append(Array.from({ length: 7 }, (_, i) => ({ id: i, g: i % 2 })));
    const page = (offset: number) => find({ sort: [{ column: 'g', dir: 'desc' }], limit: 3, offset });
    expect((await page(0)).rows.map((r) => r.id)).toEqual([1, 3, 5]);
    expect((await page(3)).rows.map((r) => r.id)).toEqual([0, 2, 4]);
    expect(await page(6)).toEqual({ rows: [{ id: 6, g: 0 }], more: false });
    expect((await page(0)).more).toBe(true);
    for (const limit of [0, 1.5, 10_001, Number.NaN]) expect(await code(find({ limit }))).toBe('bad-limit');
    expect(await code(find({ offset: -1 }))).toBe('bad-limit');
  });

  it('refuses results and values that are too large', async () => {
    await append(Array.from({ length: 3 }, () => ({ a: 'x'.repeat(900_000) })));
    expect(await code(find())).toBe('too-large');
    expect((await find({ limit: 2 })).rows).toHaveLength(2);
    expect(await code(append({ a: 'x'.repeat(1024 * 1024 + 1) }))).toBe('too-large');
    expect(await code(append(Array.from({ length: 10_001 }, () => ({ a: 1 }))))).toBe('too-many');
  });

  it('fails for a missing file or table and for rows that are not objects', async () => {
    expect(await code(find())).toBe('no-file');
    expect(await code(append({ a: 1 }, { create: false }))).toBe('no-file');
    expect(existsSync(file)).toBe(false);
    await append({ a: 1 }, { table: 'other' });
    expect(await code(find())).toBe('no-table');
    expect(await code(append({ a: 1 }, { create: false }))).toBe('no-table');
    for (const rows of [null, 'x', 5, [1], [[1]], {}]) expect(await code(append(rows as Json))).toBe('bad-rows');
    expect(await append([])).toEqual({ count: 0, ids: [] });
    writeFileSync(file, 'this is not a database, it is a long enough text file to have a header'.repeat(30));
    expect(await code(find())).toBe('not-a-database');
  });

  it('reads a view but does not write to one', async () => {
    sql('CREATE TABLE b (a); INSERT INTO b VALUES (1); CREATE VIEW t AS SELECT a FROM b');
    expect((await find()).rows).toEqual([{ a: 1 }]);
    expect(await code(append({ a: 2 }))).toBe('bad-table');
  });

  it('gives the row id of each new row', async () => {
    expect(await append([{ a: 1 }, { a: 2 }])).toEqual({ count: 2, ids: [1, 2] });
  });
});

describe('the Node driver', () => {
  const t = tableOperations(nodeTables());
  const req = (file: string) => ({ file, table: 't', rows: { a: 1 }, create: true, newColumns: 'add' as const });

  it('leaves no empty file behind when the first write fails', async () => {
    const file = join(dir, 'fresh.sqlite');
    await expect(t.append({ ...req(file), rows: { a: 'x'.repeat(2_000_000) } })).rejects.toThrow();
    expect(existsSync(file)).toBe(false);
  });

  it('does not read the path as an address or as memory', async () => {
    for (const file of ['', ' ', ':memory:', 'file:x.sqlite?mode=memory'])
      await expect(
        t.find({ ...req(file), conditions: [], combine: 'all', columns: [], sort: [], limit: 1, offset: 0 }),
      ).rejects.toMatchObject({ code: 'no-file' });
  });

  it('says a locked file is busy, in a way that can be retried', async () => {
    const file = join(dir, 'busy.sqlite');
    await t.append(req(file));
    const other = new DatabaseSync(file);
    other.exec('BEGIN IMMEDIATE');
    const quick = tableOperations(nodeTables({ busyMs: 50 }));
    await expect(quick.append(req(file))).rejects.toMatchObject({ code: 'db-busy', retryable: true });
    other.exec('COMMIT');
    other.close();
    expect(await quick.append(req(file))).toMatchObject({ count: 1 });
  });
});
