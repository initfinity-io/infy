// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { PortType } from '@initfinity/node-api';
import { describe, expect, it } from 'vitest';
import { compile, type HostInfo, type ResolvedType } from '../plan/index.js';
import { fixtureRegistry } from '../testing/plan-fixtures.js';
import { runSync } from '../testing/run-sync.js';
import { fold, reinvoke } from './index.js';
import { MAX_MAP_ITEMS } from './subflow.js';

const HOST: HostInfo = {
  executors: ['quickjs', 'inline'],
  permissions: { net: {}, fs: false, env: false, exec: true, code: true, secrets: true, caps: [] },
};
const any: PortType = { kind: 'any', optional: true };
const json = { kind: 'json', optional: true } as const;
const map: ResolvedType = {
  manifest: {
    type: 't.map',
    version: 1,
    inputs: { in: any },
    outputs: { out: any, errors: any },
    config: { flow: json, concurrency: json, onError: json },
  },
  subflow: true,
  map: true,
  hash: 'sha256:fixture-t.map',
  executor: 'inline',
};

const node = (id: string, type: string, config: object = {}) => ({ id, type: `t.${type}`, version: 1, config });
const callee = (nodes: object[], edges: [string, string][], inputs: object = { item: {} }) => ({
  inputs,
  outputs: { result: {} },
  nodes,
  edges: edges.map(([from, to]) => ({ from, to })),
});
const compiled = (items: unknown, flow: object, config: object = {}, nodes: object[] = [], edges: object[] = []) =>
  compile(
    {
      format: 'initfinity.flow/1',
      id: 'f',
      name: 'f',
      nodes: [node('v', 'const', { value: items }), node('m', 'map', { flow, ...config }), ...nodes],
      edges: [{ from: 'v.out', to: 'm.in' }, ...edges],
    },
    fixtureRegistry({ 't.map': map }),
    HOST,
  );
const plan = (...args: Parameters<typeof compiled>) => {
  const r = compiled(...args);
  expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return r.plan!;
};

const addTen = callee(
  [node('a', 'add', { by: 10 })],
  [
    ['$input.item', 'a.in'],
    ['a.out', '$output.result'],
  ],
);
/** Items over 2 fail with `too-big`; the others pass through. */
const picky = callee(
  [node('i', 'if', { than: 2 }), node('x', 'fail', { code: 'too-big', message: 'Too big.' })],
  [
    ['$input.item', 'i.in'],
    ['i.then', 'x.in'],
    ['i.else', '$output.result'],
  ],
);
const ask = callee(
  [node('q', 'ask')],
  [
    ['$input.item', 'q.in'],
    ['q.out', '$output.result'],
  ],
);
/** Items over 2 fail; the others wait for an answer. */
const askOrFail = callee(
  [node('i', 'if', { than: 2 }), node('x', 'fail', { code: 'too-big' }), node('q', 'ask')],
  [
    ['$input.item', 'i.in'],
    ['i.then', 'x.in'],
    ['i.else', 'q.in'],
    ['q.out', '$output.result'],
  ],
);

describe('map', () => {
  it('runs the callee once per item, in order, under ids that name the item', () => {
    const run = runSync(plan([1, 2, 3], addTen));
    expect(run.finish?.status).toBe('succeeded');
    expect(run.state.outputs['m.out']).toEqual([11, 12, 13]);
    expect(run.state.outputs['m.errors']).toEqual([]);
    const second = run.events.find((e) => 'activation' in e && e.activation === 'm@0.0#1/a@0.0');
    expect(second?.parent).toBe('m@0.0');
    expect(run.events.filter((e) => e.type === 'RunFinished')).toHaveLength(1);
  });

  it('gives the callee the index', () => {
    const byIndex = callee(
      [node('a', 'add', { by: 0 })],
      [
        ['$input.index', 'a.in'],
        ['a.out', '$output.result'],
      ],
      { index: {} },
    );
    expect(runSync(plan(['x', 'y'], byIndex)).state.outputs['m.out']).toEqual([0, 1]);
  });

  it('completes at once with an empty list', () => {
    const run = runSync(plan([], addTen));
    expect(run.finish?.status).toBe('succeeded');
    expect(run.state.outputs['m.out']).toEqual([]);
  });

  it.each([
    ['text', 'nope', 'string'],
    ['null', null, 'null'],
    ['too many items', Array.from({ length: MAX_MAP_ITEMS + 1 }, (_, i) => i), String(MAX_MAP_ITEMS)],
  ])('refuses %s with map-input', (_name, items, said) => {
    const run = runSync(plan(items, addTen));
    expect(run.finish).toMatchObject({ status: 'failed', error: { node: 'm', slug: 'map-input' } });
    expect(run.finish?.error?.message).toContain(said);
  });

  it('refuses a callee that does not take item and return result', () => {
    const bad = callee(
      [node('a', 'add')],
      [
        ['$input.x', 'a.in'],
        ['a.out', '$output.result'],
      ],
      { x: {} },
    );
    expect(compiled([1], bad).diagnostics.map((d) => d.code)).toContain('IF1308');
  });

  it('stops at the first failing item and starts no more', () => {
    const run = runSync(plan([1, 5, 2], picky));
    expect(run.finish).toMatchObject({ status: 'failed', error: { node: 'm', slug: 'map-failed' } });
    expect(run.finish?.error?.message).toBe('Item 1 of m failed at x: Too big.');
    expect(run.events.some((e) => 'activation' in e && e.activation.startsWith('m@0.0#2/'))).toBe(false);
  });

  it('a failure takes the error edge with the item in its data', () => {
    const p = plan([5], picky, {}, [node('h', 'pass')], [{ from: 'm.error', to: 'h.in', kind: 'error' }]);
    const run = runSync(p);
    expect(run.finish?.status).toBe('succeeded');
    expect(run.state.outputs['h.out']).toMatchObject({ code: 'map-failed', data: { index: 0, code: 'too-big' } });
  });

  it('continue leaves null for a failed item and lists it in errors', () => {
    const run = runSync(plan([1, 5, 2], picky, { onError: 'continue' }));
    expect(run.finish?.status).toBe('succeeded');
    expect(run.state.outputs['m.out']).toEqual([1, null, 2]);
    expect(run.state.outputs['m.errors']).toEqual([{ index: 1, code: 'too-big', message: 'Too big.', node: 'x' }]);
  });

  it('a failing item cancels the ones still in flight', () => {
    const run = runSync(plan([1, 5], askOrFail, { concurrency: 2 }));
    expect(run.finish).toMatchObject({ status: 'failed', error: { slug: 'map-failed' } });
    expect(run.events.some((e) => e.type === 'NodeCanceled' && e.activation === 'm@0.0#0/q@0.0')).toBe(true);
  });
});

describe('map with items that wait', () => {
  it.each([
    [undefined, 1],
    ['many', 1],
    [0, 1],
    [2, 2],
    [99, 16],
  ])('concurrency %s keeps %i in flight', (concurrency, waiting) => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    const run = runSync(plan(items, ask, concurrency === undefined ? {} : { concurrency }));
    expect(run.finish?.status).toBe('suspended');
    expect(run.finish?.awaiting).toHaveLength(waiting);
  });

  it('starts the next item as each is answered, and a replayed log rebuilds the result', () => {
    const p = plan([1, 2, 3], ask, { concurrency: 2 });
    const run = runSync(p, {
      resume: [
        { activation: 'm@0.0#1/q@0.0', answer: 'b' },
        { activation: 'm@0.0#0/q@0.0', answer: 'a' },
        { activation: 'm@0.0#2/q@0.0', answer: 'c' },
      ],
    });
    expect(run.firstFinish?.awaiting).toEqual(['m@0.0#0/q@0.0', 'm@0.0#1/q@0.0']);
    expect(run.finish?.status).toBe('succeeded');
    expect(run.state.outputs['m.out']).toEqual(['a', 'b', 'c']);
    expect(fold(p, run.events).outputs['m.out']).toEqual(['a', 'b', 'c']);
  });

  it('canceling the run withdraws every waiting item', () => {
    const run = runSync(plan([1, 2], ask, { concurrency: 2 }), { cancelAfterSuspend: true });
    expect(run.finish?.status).toBe('canceled');
    expect(run.state.acts['m@0.0']?.status).toBe('canceled');
  });

  it('reinvoke leaves waiting items alone', () => {
    const p = plan([1, 2], ask, { concurrency: 2 });
    expect(reinvoke(p, runSync(p).state)).toEqual([]);
  });
});
