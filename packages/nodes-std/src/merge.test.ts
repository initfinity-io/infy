// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { createNodeHost, runFlow } from '@initfinity/host-node';
import { compile, type Permissions } from '@initfinity/runtime';
import { describe, expect, it } from 'vitest';
import { stdImpls, stdRegistry } from './index.js';

const perms: Permissions = { net: {}, fs: false, env: false, exec: false, code: true, secrets: true, caps: [] };
const merge = async (a: unknown, b: unknown, config: object) => {
  const f = {
    format: 'initfinity.flow/1',
    id: 'f',
    name: 'f',
    nodes: [
      { id: 'a', type: 'std.const', version: 1, config: { value: a } },
      { id: 'b', type: 'std.const', version: 1, config: { value: b } },
      { id: 'm', type: 'std.array.merge', version: 1, config },
    ],
    edges: [
      { from: 'a.out', to: 'm.a' },
      { from: 'b.out', to: 'm.b' },
    ],
  };
  const nh = createNodeHost({ nodes: stdImpls(), permissions: perms });
  const c = compile(f, stdRegistry(), nh.info);
  expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const r = await (await runFlow(c.plan!, nh)).done;
  nh.dispose();
  return r;
};
const out = (r: { state: { outputs: { [k: string]: unknown } } }) => r.state.outputs['m.out'];

const users = [
  { id: 1, name: 'ann' },
  { id: 2, name: 'bo' },
];
const plans = [
  { uid: 2, plan: 'pro' },
  { uid: 3, plan: 'free' },
];

describe('std.array.merge', () => {
  it('appends', async () => {
    expect(out(await merge([1], [2, 3], {}))).toEqual([1, 2, 3]);
  });
  it('pairs by position and keeps the longer tail', async () => {
    const r = await merge([{ a: 1 }, { a: 2 }], [{ b: 1 }], { mode: 'position' });
    expect(out(r)).toEqual([{ a: 1, b: 1 }, { a: 2 }]);
  });
  it('joins by key: inner, left, and outer', async () => {
    const cfg = { mode: 'key', keyA: 'id', keyB: 'uid' };
    expect(out(await merge(users, plans, cfg))).toEqual([{ id: 2, name: 'bo', uid: 2, plan: 'pro' }]);
    expect(out(await merge(users, plans, { ...cfg, join: 'left' }))).toEqual([
      { id: 1, name: 'ann' },
      { id: 2, name: 'bo', uid: 2, plan: 'pro' },
    ]);
    expect(out(await merge(users, plans, { ...cfg, join: 'outer' }))).toEqual([
      { id: 1, name: 'ann' },
      { id: 2, name: 'bo', uid: 2, plan: 'pro' },
      { uid: 3, plan: 'free' },
    ]);
  });
  it('pairs every item with every item in cross mode', async () => {
    const r = await merge([{ a: 1 }, { a: 2 }], [{ b: 1 }, { b: 2 }], { mode: 'cross' });
    expect(out(r)).toHaveLength(4);
  });
  it('refuses a key join without a key and an oversized cross product', async () => {
    expect((await merge(users, plans, { mode: 'key' })).error?.slug).toBe('no-key');
    const big = Array.from({ length: 200 }, (_, i) => ({ i }));
    expect((await merge(big, big, { mode: 'cross' })).error?.slug).toBe('too-many');
  });
});
