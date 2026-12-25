// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeHost, type RunStore, runFlow } from '@initfinity/host-node';
import { defineNode, port } from '@initfinity/node-api';
import { compile, type Logged, type Permissions, type Registry } from '@initfinity/runtime';
import { afterAll, describe, expect, it } from 'vitest';
import { stdImpls, stdRegistry } from './index.js';

const dir = mkdtempSync(join(tmpdir(), 'infy-table-nodes-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
const newFile = () => join(dir, `f${n++}.sqlite`);

const perms = (o: Partial<Permissions> = {}): Permissions => ({
  net: {},
  fs: { read: [dir], write: [dir] },
  env: false,
  exec: false,
  code: true,
  secrets: false,
  caps: ['table'],
  ...o,
});
// A node behind a gated sink, to see where the engine asks first.
const sinkDef = defineNode({
  type: 't.sink',
  version: 1,
  sinks: ['net'],
  inputs: { in: port.any() },
  outputs: { out: port.any() },
  run: ({ in: v }) => ({ out: (v ?? null) as never }),
});
const { run: _run, ...sinkManifest } = sinkDef;
const registry: Registry = {
  resolve: (t) =>
    t === 't.sink'
      ? { manifest: sinkManifest as never, hash: 'sha256:sink', executor: 'inline' }
      : stdRegistry().resolve(t),
};
const C = (id: string, value: unknown) => ({ id, type: 'std.const', config: { value } });
const flow = (nodes: object[], edges: object[] = []) => ({
  format: 'initfinity.flow/1',
  id: 'f',
  name: 'f',
  nodes: nodes.map((x) => ({ version: 1, config: {}, ...x })),
  edges,
});
const start = async (f: object, permissions = perms(), o: object = {}) => {
  const nh = createNodeHost({
    nodes: { ...stdImpls(), 't.sink': { executor: 'inline', def: sinkDef } },
    permissions,
    allowPrivate: true,
  });
  const c = compile(f, registry, nh.info);
  const errors = c.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
  return {
    errors,
    warnings: c.diagnostics.map((d) => d.code),
    r: c.plan && (await (await runFlow(c.plan, nh, o)).done),
  };
};
const save = (file: string, rows: unknown, type = 'std.table.upsert') =>
  flow(
    [
      C('rows', rows),
      { id: 'save', type, config: { file, table: 'people', ...(type.endsWith('upsert') ? { key: 'id' } : {}) } },
    ],
    [{ from: 'rows.out', to: 'save.rows' }],
  );
const find = (file: string, config: object = {}) => ({
  id: 'find',
  type: 'std.table.find',
  config: { file, table: 'people', ...config },
});

describe('table nodes in a flow', () => {
  it('saves rows, then finds one by a value from the flow', async () => {
    const file = newFile();
    const saved = await start(
      save(file, [
        { id: 1, name: 'Ada' },
        { id: 2, name: 'Bo' },
      ]),
    );
    expect(saved.r?.state.outputs).toMatchObject({ 'save.unchanged': 0, 'save.total': 2, 'save.updated': [] });
    const { r } = await start(flow([C('who', { name: 'Bo' }), find(file)], [{ from: 'who.out', to: 'find.match' }]));
    expect(r?.state.outputs).toMatchObject({
      'find.first': { id: 2, name: 'Bo' },
      'find.count': 1,
      'find.more': false,
    });
  });

  it('gives a null first row when nothing matches, and all rows with no match input', async () => {
    const file = newFile();
    await start(save(file, { id: 1 }, 'std.table.append'));
    const all = await start(flow([find(file)]));
    expect(all.r?.state.outputs['find.count']).toBe(1);
    const none = await start(flow([find(file, { conditions: [{ path: 'id', op: 'gt', than: 5 }] })]));
    expect(none.r?.state.outputs).toMatchObject({ 'find.rows': [], 'find.first': null });
  });

  it('fails with a clear error for bad settings', async () => {
    const file = newFile();
    await start(save(file, { id: 1 }));
    for (const [config, slug] of [
      [{ conditions: 'x' }, 'bad-conditions'],
      [{ sort: { column: 'id' } }, 'bad-sort'],
      [{ limit: 0 }, 'bad-limit'],
      [{ table: 'nope' }, 'no-table'],
    ] as const) {
      const { r } = await start(flow([find(file, config)]));
      expect(r?.error?.slug, slug).toBe(slug);
    }
  });

  it('is refused at compile time without file access or the capability', async () => {
    const file = newFile();
    expect((await start(save(file, { id: 1 }), perms({ caps: [] }))).errors).toEqual(['IF1201']);
    expect((await start(save(file, { id: 1 }), perms({ fs: false }))).errors).toEqual(['IF1201']);
    // What a hosted run grants.
    expect((await start(save(file, { id: 1 }), perms({ fs: false, caps: ['agent', 'llm'] }))).errors).toEqual([
      'IF1201',
      'IF1201',
    ]);
  });

  it('is refused outside the allowed paths, and may read but not write a read-only one', async () => {
    const outside = join(tmpdir(), 'infy-table-outside.sqlite');
    expect((await start(save(outside, { id: 1 }))).r?.error?.slug).toBe('permission-denied');
    expect((await start(save(join(dir, '../x.sqlite'), { id: 1 }))).r?.error?.slug).toBe('permission-denied');
    expect((await start(save(`${dir}/../x.sqlite`, { id: 1 }))).r?.error?.slug).toBe('permission-denied');
    expect(existsSync(outside)).toBe(false);
    const file = newFile();
    await start(save(file, { id: 1 }));
    const readOnly = perms({ fs: { read: [dir], write: [] } });
    expect((await start(save(file, { id: 2 }), readOnly)).r?.error?.slug).toBe('permission-denied');
    expect((await start(flow([find(file)]), readOnly)).r?.state.outputs['find.count']).toBe(1);
  });

  it('mirrors a source with several pages, and leaves the table alone when one page fails', async () => {
    let people = [1, 2, 3, 4, 5];
    let broken = false;
    let calls = 0;
    const server = http.createServer((req, res) => {
      calls++;
      const page = Number(new URL(req.url ?? '', 'http://x').searchParams.get('page') ?? 1);
      if (broken && page === 3) res.statusCode = 500;
      else if (page * 2 < people.length) res.setHeader('link', `</?page=${page + 1}>; rel="next"`);
      res.end(JSON.stringify(people.slice(page * 2 - 2, page * 2).map((id) => ({ id }))));
    });
    await new Promise<void>((r) => server.listen(0, r));
    const file = newFile();
    const url = `http://localhost:${(server.address() as AddressInfo).port}/`;
    const f = flow(
      [
        { id: 'get', type: 'std.http', config: { url, paging: 'link' }, needs: { net: ['localhost'] } },
        { id: 'save', type: 'std.table.upsert', config: { file, table: 'people', key: 'id', missing: 'delete' } },
      ],
      [{ from: 'get.items', to: 'save.rows' }],
    );
    const ids = async () =>
      ((await start(flow([find(file)]))).r?.state.outputs['find.rows'] as { id: number }[]).map((r) => r.id);
    try {
      const first = await start(f);
      expect(first.errors).toEqual([]);
      expect(first.r?.state.outputs['get.pages']).toBe(3);
      expect(await ids()).toEqual([1, 2, 3, 4, 5]);
      broken = true;
      expect((await start(f)).r?.status).toBe('failed');
      expect(await ids()).toEqual([1, 2, 3, 4, 5]);
      broken = false;
      people = [1, 3, 5, 6];
      calls = 0;
      expect((await start(f)).r?.state.outputs['save.removed']).toEqual([{ id: 2 }, { id: 4 }]);
      expect(calls).toBe(2);
      expect(await ids()).toEqual([1, 3, 5, 6]);
    } finally {
      server.close();
    }
  });

  it('marks rows that vanished from the source with the time of the run', async () => {
    const file = newFile();
    await start(save(file, [{ id: 1 }, { id: 2 }]));
    const f = save(file, [{ id: 1 }]);
    Object.assign((f.nodes[1] as { config: object }).config, { missing: 'mark' });
    const { r } = await start(f);
    expect(r?.error).toBeUndefined();
    expect(r?.state.outputs['save.removed']).toEqual([{ id: 2 }]);
    const all = await start(flow([find(file)]));
    expect(all.r?.state.outputs['find.rows']).toEqual([
      { id: 1, removed_at: null },
      { id: 2, removed_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/) },
    ]);
  });

  it('replays a write and a read from the log without the file', async () => {
    const file = newFile();
    const log: Logged[] = [];
    const store: RunStore = {
      append: async (_id, ev) => void log.push(ev),
      load: async () => log,
      list: async () => [],
    };
    const f = flow(
      [
        C('rows', { id: 1, name: 'Ada' }),
        { id: 'save', type: 'std.table.upsert', config: { file, table: 'people', key: 'id' } },
        { id: 'find', type: 'std.table.find', config: { file, table: 'people' } },
      ],
      [
        { from: 'rows.out', to: 'save.rows' },
        { from: 'save.total', to: 'find.match' },
      ],
    );
    // A number is not a valid match, so the read fails after the write is recorded.
    const first = await start(f, perms(), { store, runId: 'r' });
    expect(first.r?.error?.slug).toBe('bad-conditions');
    expect(log.filter((e) => e.type === 'EffectRecorded').map((e) => (e as unknown as { kind: string }).kind)).toEqual([
      'cap:table.write',
    ]);
    // Cut the log just after the write was recorded, as a crash would, and take the file away.
    log.splice(log.findIndex((e) => e.type === 'EffectRecorded') + 1);
    rmSync(file);
    const again = await start(f, perms(), { store, runId: 'r', resume: true });
    expect(again.r?.state.outputs['save.inserted']).toEqual([{ id: 1, name: 'Ada' }]);
    expect(existsSync(file)).toBe(false);
  });

  it('saves fetched rows without asking, and asks before stored rows reach a sink', async () => {
    const file = newFile();
    const server = http.createServer((_q, s) => s.end('[{"id":1,"name":"Ada"}]')).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      const get = await start(
        flow(
          [
            { id: 'get', type: 'std.http', config: { url }, needs: { net: ['127.0.0.1'] } },
            { id: 'save', type: 'std.table.upsert', config: { file, table: 'people', key: 'id' } },
          ],
          [{ from: 'get.json', to: 'save.rows' }],
        ),
        perms(),
        { limits: { interactive: false } },
      );
      expect(get.r?.status).toBe('succeeded');
      expect(get.warnings).not.toContain('IF1403');
    } finally {
      server.close();
    }
    const sink = flow([find(file), { id: 's', type: 't.sink' }], [{ from: 'find.rows', to: 's.in' }]);
    const blocked = await start(sink, perms(), { limits: { interactive: false } });
    expect(blocked.warnings).toContain('IF1403');
    expect(blocked.r?.error?.slug).toBe('taint-blocked');
  });

  it('does not taint what a write returns when its input was clean', async () => {
    const f = save(newFile(), { id: 1 }) as { nodes: object[]; edges: object[] };
    f.nodes.push({ id: 's', type: 't.sink', version: 1, config: {} });
    f.edges.push({ from: 'save.inserted', to: 's.in' });
    const { r, warnings } = await start(f, perms(), { limits: { interactive: false } });
    expect(warnings).not.toContain('IF1403');
    expect(r?.status).toBe('succeeded');
  });
});
