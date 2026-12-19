// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeHost, fileRunStore, runFlow } from '@initfinity/host-node';
import { compile, type Permissions } from '@initfinity/runtime';
import { describe, expect, it } from 'vitest';
import { stdImpls, stdRegistry } from './index.js';

const perms: Permissions = { net: {}, fs: false, env: false, exec: false, code: true, secrets: true, caps: [] };
const build = (f: object) => {
  const nh = createNodeHost({ nodes: stdImpls(), permissions: perms });
  return { nh, c: compile(f, stdRegistry(), nh.info) };
};
const mapFlow = (items: unknown, callee: object, config: object = {}, extra: object[] = [], edges: object[] = []) => ({
  format: 'initfinity.flow/1',
  id: 'f',
  name: 'f',
  nodes: [
    { id: 'v', type: 'std.const', version: 1, config: { value: items } },
    { id: 'm', type: 'std.map', version: 1, config: { flow: callee, ...config } },
    ...extra,
  ],
  edges: [{ from: 'v.out', to: 'm.in' }, ...edges],
});
const run = async (f: object) => {
  const { nh, c } = build(f);
  expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const r = await (await runFlow(c.plan!, nh)).done;
  nh.dispose();
  return r;
};
const out = (r: { state: { outputs: { [k: string]: unknown } } }, k: string) => r.state.outputs[k];

const triple = {
  inputs: { item: {} },
  outputs: { result: {} },
  nodes: [
    { id: 'k', type: 'std.const', version: 1, config: { value: 3 } },
    { id: 'x', type: 'std.math', version: 1, config: { op: 'mul' } },
  ],
  edges: [
    { from: '$input.item', to: 'x.a' },
    { from: 'k.out', to: 'x.b' },
    { from: 'x.out', to: '$output.result' },
  ],
};
// Items over 2 go to a Stop; the others pass through.
const picky = {
  inputs: { item: {} },
  outputs: { result: {} },
  nodes: [
    { id: 'sw', type: 'std.switch', version: 1, config: { rules: [{ name: 'big', op: 'gt', value: 2 }] } },
    { id: 'st', type: 'std.stop', version: 1, config: { code: 'too-big', message: 'Too big.' } },
  ],
  edges: [
    { from: '$input.item', to: 'sw.in' },
    { from: 'sw.big', to: 'st.in' },
    { from: 'sw.fallback', to: '$output.result' },
  ],
};
const slow = (ms: number) => ({
  inputs: { item: {} },
  outputs: { result: {} },
  nodes: [{ id: 'd', type: 'std.delay', version: 1, config: { ms } }],
  edges: [
    { from: '$input.item', to: 'd.in' },
    { from: 'd.out', to: '$output.result' },
  ],
});

describe('std.map', () => {
  it('runs the callee once per item and keeps the order', async () => {
    const r = await run(mapFlow([1, 2, 3, 4], triple));
    expect(r.status).toBe('succeeded');
    expect(out(r, 'm.out')).toEqual([3, 6, 9, 12]);
    expect(out(r, 'm.errors')).toEqual([]);
  });
  it('finishes at once with an empty list', async () => {
    const r = await run(mapFlow([], triple));
    expect(r.status).toBe('succeeded');
    expect(out(r, 'm.out')).toEqual([]);
  });
  it('refuses input that is not a list, and a list that is too long', async () => {
    expect((await run(mapFlow('nope', triple))).error?.slug).toBe('map-input');
    expect(
      (
        await run(
          mapFlow(
            Array.from({ length: 1001 }, (_, i) => i),
            triple,
          ),
        )
      ).error?.slug,
    ).toBe('map-input');
  });
  it('fails on the first failing item and says which', async () => {
    const r = await run(mapFlow([1, 5, 2], picky));
    expect(r.status).toBe('failed');
    expect(r.error?.slug).toBe('map-failed');
    expect(r.error?.message).toContain('Item 1');
  });
  it('hands the failure to an error edge with the index', async () => {
    const f = mapFlow(
      [1, 5],
      picky,
      {},
      [{ id: 'h', type: 'std.merge', version: 1, config: {} }],
      [{ from: 'm.error', to: 'h.items', kind: 'error' }],
    );
    const r = await run(f);
    expect(r.status).toBe('succeeded');
    const handled = (out(r, 'h.out') as { code: string; data: { index: number; code: string } }[])[0];
    expect(handled?.code).toBe('map-failed');
    expect(handled?.data).toMatchObject({ index: 1, code: 'too-big' });
  });
  it('continues past failures when asked, leaving null and an entry in errors', async () => {
    const r = await run(mapFlow([1, 5, 2, 9], picky, { onError: 'continue' }));
    expect(r.status).toBe('succeeded');
    expect(out(r, 'm.out')).toEqual([1, null, 2, null]);
    expect(out(r, 'm.errors')).toMatchObject([
      { index: 1, code: 'too-big' },
      { index: 3, code: 'too-big' },
    ]);
  });
  it('keeps the order when items finish out of order', async () => {
    const r = await run(mapFlow([30, 1, 10], slow(0), {}));
    expect(out(r, 'm.out')).toEqual([30, 1, 10]);
  });
  it('never runs more items at once than concurrency allows', async () => {
    const peak = async (concurrency: number) => {
      const r = await run(mapFlow([1, 2, 3, 4, 5, 6], slow(15), { concurrency }));
      expect(out(r, 'm.out')).toEqual([1, 2, 3, 4, 5, 6]);
      let live = 0,
        max = 0;
      for (const e of r.events) {
        if (!('activation' in e) || !/#\d+\/d@/.test(e.activation)) continue;
        if (e.type === 'NodeStarted') max = Math.max(max, ++live);
        else if (e.type === 'NodeCompleted') live--;
      }
      return max;
    };
    expect(await peak(1)).toBe(1);
    expect(await peak(3)).toBe(3);
  });
  it('takes a callee that is not item and result as a wiring error', () => {
    const bad = {
      ...triple,
      inputs: { x: {} },
      edges: triple.edges.map((e) => ({ ...e, from: e.from.replace('item', 'x') })),
    };
    const { c } = build(mapFlow([1], bad));
    expect(c.diagnostics.some((d) => d.code === 'IF1308')).toBe(true);
  });
  it('suspends while items wait for a person and finishes as each is answered', async () => {
    const ask = {
      inputs: { item: {} },
      outputs: { result: {} },
      nodes: [{ id: 'ap', type: 'std.approve', version: 1, config: { title: 'ok?' } }],
      edges: [
        { from: '$input.item', to: 'ap.in' },
        { from: 'ap.approved', to: '$output.result' },
      ],
    };
    const { nh, c } = build(mapFlow([1, 2, 3], ask, { concurrency: 2 }));
    expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const store = fileRunStore(mkdtempSync(join(tmpdir(), 'infy-map-')));
    let r = await (await runFlow(c.plan!, nh, { runId: 'r1', store })).done;
    const asked: string[][] = [];
    for (let i = 0; i < 6 && r.status === 'suspended'; i++) {
      asked.push(r.awaiting ?? []);
      const answer = { activation: (r.awaiting ?? [])[0] ?? '', answer: 'approve' };
      r = await (await runFlow(c.plan!, nh, { runId: 'r1', store, resume: true, answer })).done;
    }
    nh.dispose();
    expect(asked[0]).toHaveLength(2); // the third waits for a place
    expect(asked[0]?.[0]).toMatch(/^m@0\.0#0\/ap@/);
    expect(r.status).toBe('succeeded');
    expect(out(r, 'm.out')).toHaveLength(3);
    expect(asked.length).toBe(3);
  });
  it('cancels the items still running when one fails', async () => {
    const mixed = {
      inputs: { item: {} },
      outputs: { result: {} },
      nodes: [
        { id: 'sw', type: 'std.switch', version: 1, config: { rules: [{ name: 'big', op: 'gt', value: 2 }] } },
        { id: 'st', type: 'std.stop', version: 1, config: { code: 'too-big', message: 'Too big.' } },
        { id: 'd', type: 'std.delay', version: 1, config: { ms: 5000 } },
      ],
      edges: [
        { from: '$input.item', to: 'sw.in' },
        { from: 'sw.big', to: 'st.in' },
        { from: 'sw.fallback', to: 'd.in' },
        { from: 'd.out', to: '$output.result' },
      ],
    };
    const t = Date.now();
    const r = await run(mapFlow([1, 2, 9], mixed, { concurrency: 3 }));
    expect(Date.now() - t).toBeLessThan(3000);
    expect(r.error?.slug).toBe('map-failed');
    expect(r.events.some((e) => e.type === 'NodeCompleted' && 'activation' in e && /\/d@/.test(e.activation))).toBe(
      false,
    );
  });
});
