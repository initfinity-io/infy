// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { createRegistry } from './commands/index.js';
import { testContext } from './testing.js';

/** The skill at the root of the repository, for people who install it from there instead of with `agent install`. */
const committed = fileURLToPath(new URL('../../../skills/initfinity/', import.meta.url));

it('skills/initfinity holds what `initfinity agent install` writes', async () => {
  const ctx = testContext({});
  await createRegistry().run(['agent', 'install', '--target', 'claude'], ctx);
  for (const file of ['SKILL.md', ...['fdl', 'errors', 'diagnostics', 'exit-codes'].map((f) => `references/${f}.md`)]) {
    const text = await ctx.fs.readText(`/work/.claude/skills/initfinity/${file}`);
    const at = path.join(committed, file);
    if (process.env.UPDATE_SKILL === '1') {
      mkdirSync(path.dirname(at), { recursive: true });
      writeFileSync(at, text);
    }
    expect(existsSync(at) && readFileSync(at, 'utf8').replaceAll('\r\n', '\n'), `${file}: run UPDATE_SKILL=1`).toBe(
      text,
    );
  }
});
