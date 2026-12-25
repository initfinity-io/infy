// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import * as rt from '@initfinity/runtime';
import { describe, expect, it } from 'vitest';
import { runInputs, triggerInputs } from './input-check.js';

const flow = { inputs: { n: { type: 'number', required: true }, lang: { type: 'string', default: 'en' } } } as never;
const hook = (config: object = {}) =>
  ({ id: 'h', kind: 'webhook', config, input: { n: '$.n', lang: '$.lang' } }) as never;
const codes = (r: rt.InputsResult) => (r.ok ? [] : r.diagnostics.map((d) => d.code));

describe('runInputs', () => {
  it('is strict from the command line, and fills defaults', () => {
    expect(runInputs(rt, flow, { n: 1 })).toMatchObject({ ok: true, inputs: { n: 1, lang: 'en' } });
    expect(codes(runInputs(rt, flow, undefined))).toEqual(['IF2101']);
    expect(codes(runInputs(rt, flow, { n: '1', x: 2 }))).toEqual(['IF2102', 'IF2103']);
    expect(runInputs(rt, {} as never, undefined)).toMatchObject({ ok: true, inputs: {} });
  });
  it('reads a trigger payload the way the trigger asks', () => {
    expect(runInputs(rt, flow, { n: '1' }, hook({ inputMode: 'coerce' }))).toMatchObject({
      ok: true,
      inputs: { n: 1 },
    });
    expect(codes(runInputs(rt, flow, { n: '1' }, hook({ inputMode: 'strict' })))).toEqual(['IF2102']);
  });
  it('checks only what was sent when the trigger does not ask', () => {
    expect(runInputs(rt, flow, {}, hook())).toMatchObject({ ok: true, inputs: {} });
    expect(codes(runInputs(rt, flow, { n: 'x' }, hook()))).toEqual(['IF2102']);
  });
});

describe('triggerInputs', () => {
  it('leaves a payload alone without inputMode', () => {
    expect(triggerInputs(rt, flow, hook(), { n: 'x' } as never)).toEqual({
      ok: true,
      inputs: { n: 'x' },
      warnings: [],
    });
  });
  it('checks it with inputMode', () => {
    expect(codes(triggerInputs(rt, flow, hook({ inputMode: 'coerce' }), { n: 'x' } as never))).toEqual(['IF2104']);
  });
});
