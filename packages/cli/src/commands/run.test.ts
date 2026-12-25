// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import type { Logged } from '@initfinity/runtime';
import { describe, expect, it } from 'vitest';
import { testContext } from '../testing.js';
import { createRegistry } from './index.js';

const reg = createRegistry();
const node = (id: string, type: string, config: object = {}) => ({ id, type, version: 1, config });
const flow = (nodes: object[], edges: object[] = []) =>
  JSON.stringify({ format: 'initfinity.flow/1', id: 'f', name: 'f', nodes, edges });
const SUM = flow(
  [node('a', 'std.const', { value: 2 }), node('b', 'std.const', { value: 3 }), node('s', 'std.math', { op: 'add' })],
  [
    { from: 'a.out', to: 's.a' },
    { from: 'b.out', to: 's.b' },
  ],
);
const ASK = flow([node('ok', 'std.approve', { title: 'Ship it?' })]);
const FETCH = flow([node('h', 'std.http', { url: 'https://api.example.test/x' })]);

/** The run store is injected so no test writes to disk. */
const memStore = () => {
  const logs = new Map<string, Logged[]>();
  return {
    logs,
    append: async (id: string, e: Logged) => void logs.set(id, [...(logs.get(id) ?? []), e]),
    load: async (id: string) => logs.get(id) ?? [],
    list: async () => [...logs.keys()],
  };
};
const run = async (argv: string[], files: Record<string, string>, store = memStore()) => {
  const ctx = { ...testContext(files), runStore: store } as ReturnType<typeof testContext>;
  const r = await reg.run(['run', ...argv], ctx);
  if (process.env.DBG) console.log(JSON.stringify(r.envelope));
  return { ...r, store, data: (r.envelope as { data?: any }).data, error: (r.envelope as { error?: any }).error };
};

describe('run', () => {
  it('names --allow-fs when a table node has no grant', async () => {
    const f = flow([node('t', 'std.table.find', { file: '/work/data/crm.sqlite', table: 'people' })]);
    const r = await run(['t.json'], { '/work/t.json': f });
    expect(r.exit).toBe(13);
    expect(JSON.stringify(r.envelope)).toContain('--allow-fs');
    // With the grant it gets as far as looking for the file.
    const ok = await run(['t.json', '--allow-fs', '/work/data'], { '/work/t.json': f });
    expect(JSON.stringify(ok.envelope)).toContain('There is no file /work/data/crm.sqlite.');
  });

  it('runs a flow, prints its outputs and exits 0', async () => {
    const r = await run(['flows/sum.json', '--run-id', 'r1'], { '/work/flows/sum.json': SUM });
    expect(r.exit).toBe(0);
    expect(r.data).toMatchObject({ status: 'succeeded', runId: 'r1', outputs: { 's.out': 5 } });
    expect(r.data.trace.length).toBe(3);
    expect(r.store.logs.get('r1')!.length).toBeGreaterThan(0);
  });

  it('exits 11 when a run waits on a person, and --resume continues it with the answer', async () => {
    const first = await run(['flows/ask.json', '--run-id', 'r2'], { '/work/flows/ask.json': ASK });
    expect(first.exit).toBe(11);
    expect(first.data.awaiting).toEqual(['ok@0.0']);
    expect(first.data.next).toContain('--resume --run-id r2 --answer ok@0.0');
    const second = await run(
      ['flows/ask.json', '--run-id', 'r2', '--resume', '--answer', 'ok@0.0', '--answer-value', '"approve"'],
      { '/work/flows/ask.json': ASK },
      first.store,
    );
    expect(second.data.status).toBe('succeeded');
    expect(second.exit).toBe(0);
  });

  it('exits 13 and runs nothing when the flow needs a host that was not allowed; --allow-net grants it', async () => {
    const denied = await run(['flows/fetch.json', '--run-id', 'r3'], { '/work/flows/fetch.json': FETCH });
    expect(denied.exit).toBe(13);
    expect(denied.data).toMatchObject({ status: 'permission-needed', trace: [] });
    expect(denied.store.logs.size).toBe(0);
    // The runtime names no flag; the CLI adds its own.
    expect((denied.data as { diagnostics: { message: string }[] }).diagnostics[0]!.message).toMatch(
      /Allow it with --allow-net <host>\.$/,
    );
    const allowed = await run(
      ['flows/fetch.json', '--run-id', 'r3', '--allow-net', 'api.example.test', '--dry-never'],
      { '/work/flows/fetch.json': FETCH },
    );
    expect(allowed.exit).not.toBe(13);
  });

  it('exits 3 for a flow that does not compile', async () => {
    const r = await run(['flows/bad.json'], { '/work/flows/bad.json': flow([node('x', 'std.nope')]) });
    expect(r.exit).toBe(3);
    expect(r.data.status).toBe('invalid');
  });

  it('reports usage, missing and unreadable files with the tool codes', async () => {
    expect((await run(['missing.json'], {})).exit).toBe(5);
    expect((await run(['a.json'], { '/work/a.json': '{' })).exit).toBe(2);
    expect((await run(['a.json'], { '/work/a.json': '{"format":"other"}' })).exit).toBe(2);
    expect((await run(['a.json', '--resume'], { '/work/a.json': SUM })).exit).toBe(2);
    expect((await run(['flows/sum.json', '--run-id', 'nope', '--resume'], { '/work/flows/sum.json': SUM })).exit).toBe(
      5,
    );
  });
});

describe('run inputs and triggers', () => {
  const WITH_INPUT = JSON.stringify({
    format: 'initfinity.flow/1',
    id: 'f',
    name: 'f',
    inputs: { a: { type: 'number' }, b: { type: 'number' } },
    triggers: [{ id: 'hook', kind: 'webhook', config: { method: 'POST', path: '/x' }, input: { a: '$.x', b: '$.y' } }],
    nodes: [node('s', 'std.math', { op: 'add' })],
    edges: [
      { from: '$input.a', to: 's.a' },
      { from: '$input.b', to: 's.b' },
    ],
  });
  const files = { '/work/f.json': WITH_INPUT, '/work/p.json': '{"x":4,"y":5}' };
  it('--input fills the flow inputs, and a file works as @path', async () => {
    expect((await run(['f.json', '--input', '{"a":1,"b":2}'], files)).data.outputs).toMatchObject({ 's.out': 3 });
    expect(
      (await run(['f.json', '--input', '@p.json'], { ...files, '/work/p.json': '{"a":10,"b":20}' })).data.outputs,
    ).toMatchObject({ 's.out': 30 });
  });
  it('--on maps the payload through the trigger; an unknown trigger is a usage error', async () => {
    expect((await run(['f.json', '--on', 'hook', '--payload', '@p.json'], files)).data.outputs).toMatchObject({
      's.out': 9,
    });
    expect((await run(['f.json', '--on', 'nope'], files)).exit).toBe(2);
  });
  it('rejects inputs that do not fit the declared schemas, and names the problem', async () => {
    const bad = await run(['f.json', '--input', '{"a":"x","c":1}'], files);
    expect(bad.exit).toBe(2);
    expect(bad.error.message).toContain('Input a must be number, not string. (IF2102)');
    expect(bad.error.message).toContain('does not declare an input named c. (IF2103)');
  });
  it('fills defaults, refuses a missing input, and does not check a resumed run', async () => {
    const f = JSON.stringify({
      ...JSON.parse(ASK),
      inputs: { who: { type: 'string', required: true }, lang: { type: 'string', default: 'en' } },
      nodes: [...JSON.parse(ASK).nodes, node('m', 'std.merge')],
      edges: [{ from: '$input.lang', to: 'm.items' }],
    });
    const none = await run(['f.json'], { '/work/f.json': f });
    expect(none.exit).toBe(2);
    expect(none.error.message).toContain('Input who is required. (IF2101)');
    expect(none.store.logs.size).toBe(0);
    const secret = await run(['f.json', '--input', '{"who":["s3cret"]}'], { '/work/f.json': f });
    expect(secret.error.message).toContain('IF2102');
    expect(JSON.stringify(secret.envelope)).not.toContain('s3cret');
    const first = await run(['f.json', '--input', '{"who":"ada"}', '--run-id', 'r9'], { '/work/f.json': f });
    expect(first.data).toMatchObject({ status: 'suspended', outputs: { 'm.out': ['en'] } });
    const again = await run(
      ['f.json', '--resume', '--run-id', 'r9', '--answer', first.data.awaiting[0], '--answer-value', '"approve"'],
      { '/work/f.json': f },
      first.store,
    );
    expect(again.data.status).toBe('succeeded');
  });
  it('trigger fire is run --on', async () => {
    const ctx = { ...testContext(files), runStore: memStore() } as ReturnType<typeof testContext>;
    const r = await reg.run(['trigger', 'fire', 'f.json', 'hook', '--payload', '@p.json'], ctx);
    expect(r.exit).toBe(0);
    expect((r.envelope as { data: { outputs: unknown } }).data.outputs).toMatchObject({ 's.out': 9 });
    expect((await reg.run(['trigger', 'fire', 'f.json', 'nope'], ctx)).exit).toBe(2);
  });
  it('runs a flow written as FDL 1', async () => {
    const fdl =
      '#fdl 1\nflow "f"\na(std.const) value=2\nb(std.const) value=3\ns(std.math) op=add\n\na.out -> s.a\nb.out -> s.b\n';
    expect((await run(['f.fdl'], { '/work/f.fdl': fdl })).data.outputs).toMatchObject({ 's.out': 5 });
  });
});

describe("run with a flow's own node types", () => {
  const triple = {
    manifest: {
      type: 'custom.triple',
      version: 1,
      inputs: { in: { kind: 'number' } },
      outputs: { out: { kind: 'number' } },
    },
    code: 'export default defineNode({ run(i) { return { out: i.in * 3 }; } });',
  };
  const withModule = (modules: object) =>
    JSON.stringify({
      format: 'initfinity.flow/1',
      id: 'f',
      name: 'f',
      modules,
      nodes: [node('a', 'std.const', { value: 7 }), node('t', 'custom.triple')],
      edges: [{ from: 'a.out', to: 't.in' }],
    });

  it('runs a custom.* node the flow carries', async () => {
    const r = await run(['m.json', '--run-id', 'm1'], { '/work/m.json': withModule({ 'custom.triple': triple }) });
    expect(r.data).toMatchObject({ status: 'succeeded', outputs: { 't.out': 21 } });
    expect(r.exit).toBe(0);
  });

  it('refuses a module that asks for more than an embedded module may have, and runs nothing', async () => {
    const bad = { ...triple, manifest: { ...triple.manifest, needs: ['secrets'] } };
    const r = await run(['m.json', '--run-id', 'm2'], { '/work/m.json': withModule({ 'custom.triple': bad }) });
    expect(r.exit).toBe(3);
    expect(r.data.status).toBe('invalid');
    expect(r.data.diagnostics.some((d: { message: string }) => /needs/.test(d.message))).toBe(true);
    expect(r.store.logs.size).toBe(0);
  });

  it('still refuses a custom.* node that no module defines', async () => {
    const r = await run(['m.json'], { '/work/m.json': withModule({}) });
    expect(r.exit).toBe(3);
  });
});
