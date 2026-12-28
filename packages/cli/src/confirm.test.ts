// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { askYesNo, canAsk } from './confirm.js';

const answer = (text: string | null) => {
  const input = new PassThrough();
  const said = askYesNo(input, new PassThrough(), 'Save?');
  if (text === null) input.end();
  else input.write(`${text}\n`);
  return said;
};

describe('confirm', () => {
  it('takes only y or yes as a yes', async () => {
    expect(await Promise.all(['y', 'YES', ' y '].map(answer))).toEqual([true, true, true]);
    expect(await Promise.all(['', 'n', 'yep', null].map(answer))).toEqual([false, false, false, false]);
  });

  it('is a no when the command is interrupted', async () => {
    const stop = new AbortController();
    const said = askYesNo(new PassThrough(), new PassThrough(), 'Save?', stop.signal);
    stop.abort();
    expect(await said).toBe(false);
    expect(await askYesNo(new PassThrough(), new PassThrough(), 'Save?', stop.signal)).toBe(false);
  });

  it('asks only a person at a terminal', () => {
    const tty = { isTTY: true };
    expect(canAsk(tty, tty, {})).toBe(true);
    expect([canAsk({}, tty, {}), canAsk(tty, {}, {}), canAsk(tty, tty, { CI: '1' })]).toEqual([false, false, false]);
    expect(['true', 'yes', 'woodpecker'].map((CI) => canAsk(tty, tty, { CI }))).toEqual([false, false, false]);
    expect(['', '0', 'false', 'FALSE'].map((CI) => canAsk(tty, tty, { CI }))).toEqual([true, true, true, true]);
    expect(canAsk(tty, tty, { INITFINITY_NON_INTERACTIVE: '1' })).toBe(false);
    expect(canAsk(tty, tty, { INITFINITY_NON_INTERACTIVE: '0' })).toBe(true);
  });
});
