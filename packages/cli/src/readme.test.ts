// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { main } from './main.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));

it.each(['README.md', 'packages/cli/README.md'])(
  'the first flow in %s prints what it says',
  async (file) => {
    const text = readFileSync(root + file, 'utf8').replaceAll('\r\n', '\n');
    const fdl = /```fdl\n([\s\S]*?)```/.exec(text)?.[1] ?? '';
    const [, input = '', printed = ''] =
      /\$ npx -y initfinity run total\.fdl --input '(.+)'\n([\s\S]*?)```/.exec(text) ?? [];
    const cwd = mkdtempSync(path.join(tmpdir(), 'infy-readme-'));
    try {
      writeFileSync(path.join(cwd, 'total.fdl'), fdl);
      const cli = async (...argv: string[]) => {
        let out = '';
        const io = { stdout: (t: string) => void (out += t), stderr: () => {}, isTTY: true, env: {}, cwd };
        return { exit: await main(argv, io), out };
      };
      expect((await cli('check', 'total.fdl', '--strict')).exit).toBe(0);
      const ran = await cli('run', 'total.fdl', '--input', input, '--text');
      const id = /: r-\w+/;
      expect(ran.out.replace(id, '')).toBe(printed.replace(id, ''));
      expect(ran.out).toContain('succeeded');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  },
  20_000,
);
