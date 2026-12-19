// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { createNodeHost, runFlow } from '@initfinity/host-node';
import { compile, type Permissions } from '@initfinity/runtime';
import { describe, expect, it } from 'vitest';
import { stdImpls, stdRegistry } from './index.js';
import { arrayFilter } from './nodes/compute.js';

const perms: Permissions = { net: {}, fs: false, env: false, exec: false, code: true, secrets: true, caps: [] };
const items = [
  { n: 'a', age: 5, tag: 'x' },
  { n: 'b', age: 20, tag: 'y' },
  { n: 'c', age: 40, tag: 'x' },
];
const filter = async (config: object) => {
  const f = {
    format: 'initfinity.flow/1',
    id: 'f',
    name: 'f',
    nodes: [
      { id: 'v', type: 'std.const', version: 1, config: { value: items } },
      { id: 'fl', type: 'std.array.filter', version: 2, config },
    ],
    edges: [{ from: 'v.out', to: 'fl.in' }],
  };
  const nh = createNodeHost({ nodes: stdImpls(), permissions: perms });
  const c = compile(f, stdRegistry(), nh.info);
  expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const r = await (await runFlow(c.plan!, nh)).done;
  nh.dispose();
  return r;
};
const kept = (r: { state: { outputs: { [k: string]: unknown } } }) =>
  (r.state.outputs['fl.out'] as { n: string }[]).map((i) => i.n);

describe('std.array.filter v2', () => {
  it('migrates a version 1 config without changing it', () => {
    expect(arrayFilter.migrate?.[1]?.({ property: 'k', value: 'b' })).toEqual({
      property: 'k',
      value: 'b',
      conditions: [],
      match: 'all',
    });
  });
  it('keeps items that pass every condition', async () => {
    const r = await filter({
      conditions: [
        { path: 'age', op: 'gte', than: 10 },
        { path: 'tag', op: 'eq', than: 'x' },
      ],
    });
    expect(r.error).toBeUndefined();
    expect(kept(r)).toEqual(['c']);
  });
  it('keeps items that pass any condition', async () => {
    const r = await filter({
      match: 'any',
      conditions: [
        { path: 'age', op: 'lt', than: 10 },
        { path: 'tag', op: 'eq', than: 'y' },
      ],
    });
    expect(kept(r)).toEqual(['a', 'b']);
  });
  it('fails on a bad list', async () => {
    const r = await filter({ conditions: [{ path: 'age', op: 'nope' }] });
    expect(r.error?.slug).toBe('bad-conditions');
  });
});
