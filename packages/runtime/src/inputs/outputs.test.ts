// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { describe, expect, it } from 'vitest';
import { flowOutputs } from './index.js';

const e = (from: string, name: string) => ({ from, to: `$output.${name}` });

describe('flowOutputs', () => {
  it('names the declared outputs, and leaves out what nothing produced', () => {
    const flow = {
      outputs: { y: { type: 'number' }, echo: {}, none: {} },
      edges: [e('s.out', 'y'), e('$input.q', 'echo')],
    };
    expect(flowOutputs(flow, { 's.out': 3, 's.other': 1, '__input.q': 'hi' })).toEqual({
      outputs: { y: 3, echo: 'hi' },
      problems: [],
    });
  });
  it('takes the branch that ran, and keeps null, false, and 0 as values', () => {
    const flow = { outputs: { y: {} }, edges: [e('a.out', 'y'), e('b.out', 'y')] };
    expect(flowOutputs(flow, { 'b.out': 2 }).outputs).toEqual({ y: 2 });
    for (const v of [null, false, 0, ''])
      expect(flowOutputs(flow, { 'a.out': v, 'b.out': 2 }).outputs).toEqual({ y: v });
  });
  it('reports a missing required output and one that breaks its schema, without the value', () => {
    const flow = {
      outputs: { a: { required: true }, b: { type: 'integer' } },
      edges: [e('n.a', 'a'), e('n.b', 'b')],
    };
    expect(flowOutputs(flow, { 'n.b': 's3cret' }).problems).toEqual([
      'Output a has no value.',
      'Output b must be integer, not string.',
    ]);
  });
  it('is not fooled by names from Object.prototype', () => {
    expect(flowOutputs({ outputs: { x: {} }, edges: [e('constructor', 'x')] }, {}).outputs).toEqual({});
  });
});
