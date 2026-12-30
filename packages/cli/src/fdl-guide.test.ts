// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseFlowFdl } from '@initfinity/fdl';
import { afterAll, describe, expect, it } from 'vitest';
import { FDL_EXAMPLES, FDL_SYNTAX } from './fdl-guide.js';
import { main } from './main.js';

const dir = mkdtempSync(path.join(tmpdir(), 'infy-guide-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function cli(...argv: string[]) {
  let out = '';
  const exit = await main([...argv, '--json'], {
    stdout: (t) => void (out += t),
    stderr: () => {},
    isTTY: false,
    env: {},
    cwd: dir,
  });
  return { exit, out };
}

/** The exit code and the values each run must give. `http` stops before any request, for want of a grant. */
const EXPECTED: Record<string, { exit: number; text: string }> = {
  branch: { exit: 0, text: 'A is greater' },
  http: { exit: 13, text: 'permission-needed' },
  code: { exit: 0, text: '42' },
  interval: { exit: 0, text: 'succeeded' },
};

describe('the FDL this command teaches', () => {
  it('names no node that exists only in the web app', () => {
    for (const text of [FDL_SYNTAX, ...FDL_EXAMPLES.map((e) => e.fdl)]) expect(text).not.toMatch(/\bapp\.[a-z]/);
  });

  it('shows only syntax that can be copied as it is', () => {
    const spans = [...FDL_SYNTAX.matchAll(/`` (.+?) ``|`([^`]+)`/g)].map((m) => m[1] ?? m[2] ?? '');
    for (const s of spans) expect(s).not.toContain('\\`');
    const lines = spans.filter(
      (s) => /^(?:[\w-]+\([\w.]+\) \w+=[^ ]|(?:input|output) \w+=)/.test(s) && !s.includes('...'),
    );
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const line of lines) {
      const parsed = parseFlowFdl(`#fdl 1\nflow "T"\n${line}\n`, { strict: true });
      expect(parsed.diagnostics, line).toEqual([]);
    }
  });

  it.each(FDL_EXAMPLES.map((e) => [e.id, e.fdl] as const))(
    'the %s example checks clean and runs as expected',
    async (id, fdl) => {
      writeFileSync(path.join(dir, `${id}.fdl`), `${fdl}\n`);
      const checked = await cli('check', `${id}.fdl`, '--strict');
      expect(checked.exit, checked.out).toBe(0);
      const ran = await cli('run', `${id}.fdl`);
      expect(ran.exit, ran.out).toBe(EXPECTED[id]?.exit);
      expect(ran.out).toContain(EXPECTED[id]?.text);
    },
    20_000,
  );
});
