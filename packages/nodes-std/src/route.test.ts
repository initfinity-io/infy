// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { createNodeHost, runFlow } from '@initfinity/host-node';
import { compile, type Permissions } from '@initfinity/runtime';
import { describe, expect, it } from 'vitest';
import { stdImpls, stdRegistry } from './index.js';
import { objectEdit } from './nodes/edit.js';
import { holds } from './nodes/ops.js';

const perms: Permissions = { net: {}, fs: false, env: false, exec: false, code: true, secrets: true, caps: [] };
const flow = (nodes: object[], edges: object[] = []) => ({
  format: 'initfinity.flow/1',
  id: 'f',
  name: 'f',
  nodes: nodes.map((n) => ({ version: 1, config: {}, ...n })),
  edges,
});
const C = (id: string, value: unknown) => ({ id, type: 'std.const', config: { value } });
const build = (f: object) => {
  const nh = createNodeHost({ nodes: stdImpls(), permissions: perms });
  return { nh, c: compile(f, stdRegistry(), nh.info) };
};
const run = async (f: object) => {
  const { nh, c } = build(f);
  expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const r = await (await runFlow(c.plan!, nh)).done;
  nh.dispose();
  return r;
};

const rules = [
  { name: 'big', op: 'gt', value: 100 },
  { name: 'mid', op: 'gt', value: 10 },
  { name: 'tiny', op: 'lte', value: 10 },
];
const sw = (input: unknown, config: object, wire: string[] = ['big', 'mid', 'tiny', 'fallback']) =>
  flow(
    [
      C('v', input),
      { id: 'sw', type: 'std.switch', config },
      ...wire.map((w) => ({ id: `o_${w}`, type: 'std.merge' })),
    ],
    [{ from: 'v.out', to: 'sw.in' }, ...wire.map((w) => ({ from: `sw.${w}`, to: `o_${w}.items` }))],
  );
const reached = (r: Awaited<ReturnType<typeof run>>) =>
  Object.keys(r.state.outputs)
    .filter((k) => k.startsWith('o_') && r.state.outputs[k] !== undefined)
    .map((k) => k.slice(2, k.indexOf('.')))
    .sort();

describe('std.switch', () => {
  it('sends the input to the first rule that holds', async () => {
    const r = await run(sw(500, { rules }));
    expect(r.status).toBe('succeeded');
    expect(reached(r)).toEqual(['big']);
    expect(r.state.outputs['o_big.out']).toEqual([500]);
  });

  it('sends it to every rule that holds in all mode', async () => {
    const r = await run(sw(500, { rules, mode: 'all' }));
    expect(reached(r)).toEqual(['big', 'mid']);
  });

  it('falls back when nothing holds', async () => {
    const r = await run(sw('x', { rules: [{ name: 'num', op: 'gt', value: 5 }] }, ['num', 'fallback']));
    expect(reached(r)).toEqual(['fallback']);
  });

  it('tests a field of the input and still sends all of it', async () => {
    const r = await run(
      sw({ kind: 'faq', body: 'hi' }, { path: 'kind', rules: [{ name: 'faq', op: 'eq', value: 'faq' }] }, [
        'faq',
        'fallback',
      ]),
    );
    expect(r.state.outputs['o_faq.out']).toEqual([{ kind: 'faq', body: 'hi' }]);
  });

  it('has one output port per rule, so a wire to an unknown port is a compile error', () => {
    const { c } = build(sw(1, { rules }, ['nope']));
    expect(c.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('fails with bad-rules for a reserved, repeated, or unknown rule', async () => {
    for (const bad of [
      [{ name: 'fallback', op: 'eq', value: 1 }],
      [
        { name: 'a', op: 'eq', value: 1 },
        { name: 'a', op: 'eq', value: 2 },
      ],
      [{ name: 'a', op: 'sort-of', value: 1 }],
      'not a list',
    ]) {
      const r = await run(sw(1, { rules: bad }, ['fallback']));
      expect(r.status).toBe('failed');
      expect(r.error?.slug).toBe('bad-rules');
    }
  });
});

describe('holds', () => {
  it('covers the text and list tests', () => {
    expect(holds('contains', 'hello world', 'lo w')).toBe(true);
    expect(holds('contains', [1, 'a', { k: 1 }], { k: 1 })).toBe(true);
    expect(holds('contains', 5, 5)).toBe(false);
    expect(holds('startsWith', 'abc', 'ab')).toBe(true);
    expect(holds('endsWith', 'abc', 'bc')).toBe(true);
    expect(holds('matches', 'order-123', '^order-\\d+$')).toBe(true);
    expect(holds('matches', 42, '\\d+')).toBe(false);
  });

  it('refuses a bad, long, or unknown test instead of guessing', () => {
    expect(() => holds('matches', 'a', '(')).toThrow(/./);
    expect(() => holds('matches', 'a', 'a'.repeat(201))).toThrow(/longer/);
    expect(() => holds('matches', 'a'.repeat(100_001), 'a')).toThrow(/longer/);
    expect(() => holds('sort-of', 1, 1)).toThrow(/Unknown operator/);
  });
});

describe('std.stop', () => {
  const stopFlow = (edges: object[] = []) =>
    flow(
      [
        C('v', { id: 7 }),
        { id: 'st', type: 'std.stop', config: { message: 'Order 7 is invalid', code: 'bad-order' } },
        { id: 'h', type: 'std.merge' },
      ],
      [{ from: 'v.out', to: 'st.in' }, ...edges],
    );

  it('fails the run with its code and message', async () => {
    const r = await run(stopFlow());
    expect(r.status).toBe('failed');
    expect(r.error).toMatchObject({ slug: 'bad-order', message: 'Order 7 is invalid', node: 'st' });
  });

  it('sends the failure down an error edge', async () => {
    const r = await run(stopFlow([{ from: 'st.error', to: 'h.items', kind: 'error' }]));
    expect(r.status).toBe('succeeded');
    expect(r.state.outputs['h.out']).toEqual([
      { code: 'bad-order', message: 'Order 7 is invalid', data: { id: 7 }, nodeId: 'st' },
    ]);
  });
});

describe('std.object.edit', () => {
  const edit = (input: unknown, edits: unknown) => {
    const ctx = { config: { edits } } as never;
    return (objectEdit.run as (i: unknown, c: unknown) => { out: unknown })({ in: input }, ctx).out;
  };

  it('sets, creates nested objects and arrays, removes, renames, and keeps', () => {
    const input = { a: 1, user: { name: 'Sam', tmp: true }, tags: ['x', 'y', 'z'] };
    expect(edit(input, [{ op: 'set', path: 'user.role', value: 'admin' }])).toEqual({
      a: 1,
      user: { name: 'Sam', tmp: true, role: 'admin' },
      tags: ['x', 'y', 'z'],
    });
    expect(edit({}, [{ op: 'set', path: 'a.b[0].c', value: 1 }])).toEqual({ a: { b: [{ c: 1 }] } });
    expect(
      edit(input, [
        { op: 'remove', path: 'user.tmp' },
        { op: 'remove', path: 'tags[1]' },
      ]),
    ).toEqual({
      a: 1,
      user: { name: 'Sam' },
      tags: ['x', 'z'],
    });
    expect(edit(input, [{ op: 'rename', path: 'user.name', to: 'fullName' }])).toMatchObject({
      fullName: 'Sam',
      user: { tmp: true },
    });
    expect(edit(input, [{ op: 'keep', paths: ['a', 'user.name', 'missing'] }])).toEqual({
      a: 1,
      user: { name: 'Sam' },
    });
  });

  it('applies edits in order and never changes the input', () => {
    const input = { a: { b: 1 } };
    const out = edit(input, [
      { op: 'set', path: 'a.b', value: 2 },
      { op: 'rename', path: 'a.b', to: 'c' },
    ]);
    expect(out).toEqual({ a: {}, c: 2 });
    expect(input).toEqual({ a: { b: 1 } });
  });

  it('starts from an empty object when nothing is wired', () => {
    expect(edit(undefined, [{ op: 'set', path: 'a', value: 1 }])).toEqual({ a: 1 });
  });

  it('refuses prototype keys, a non-object input, and malformed edits', () => {
    for (const path of ['__proto__.x', 'a.constructor.b', 'prototype']) {
      expect(() => edit({}, [{ op: 'set', path, value: 1 }])).toThrow(/reserved/);
    }
    expect(({} as { x?: unknown }).x).toBeUndefined();
    expect(() => edit([1], [])).toThrow(/object/);
    expect(() => edit({}, 'nope')).toThrow(/list/);
    expect(() => edit({}, [{ op: 'frobnicate' }])).toThrow(/Unknown edit/);
    expect(() => edit({}, [{ op: 'set', path: '' }])).toThrow(/path/);
  });
});
