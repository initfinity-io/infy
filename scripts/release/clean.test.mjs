// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const clean = fileURLToPath(new URL('clean.mjs', import.meta.url));
const packages = fileURLToPath(new URL('../../packages', import.meta.url));

test('removes stale output and leaves the rest of the package alone', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'clean-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'dist', 'bundle'), { recursive: true });
  mkdirSync(path.join(dir, 'src'));
  writeFileSync(path.join(dir, 'dist', 'bundle', 'stale.js'), '');
  writeFileSync(path.join(dir, 'src', 'index.ts'), '');

  execFileSync(process.execPath, [clean], { cwd: dir });

  assert.equal(existsSync(path.join(dir, 'dist')), false);
  assert.equal(existsSync(path.join(dir, 'src', 'index.ts')), true);
});

test('every package that compiles with tsc cleans first', () => {
  for (const name of readdirSync(packages)) {
    const { scripts } = JSON.parse(readFileSync(path.join(packages, name, 'package.json'), 'utf8'));
    if (!scripts?.build?.includes('tsc ')) continue;
    assert.match(scripts.build, /^node \.\.\/\.\.\/scripts\/release\/clean\.mjs && /, name);
  }
});
