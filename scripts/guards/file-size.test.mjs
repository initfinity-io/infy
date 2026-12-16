// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// A shipped source file over 500 lines is split by topic. Generated files, tests, and test helpers are exempt.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const LIMIT = 500;

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', 'dist', 'testing'].includes(entry.name) && !entry.name.startsWith('.'))
        yield* sources(full);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$|^testing\.ts$/.test(entry.name)) yield full;
  }
}

test(`no shipped source file is over ${LIMIT} lines`, () => {
  const found = [];
  for (const file of sources(path.join(root, 'packages'))) {
    const text = readFileSync(file, 'utf8');
    if (text.startsWith('// Generated')) continue;
    const count = text.split('\n').length - 1;
    if (count > LIMIT) found.push(`${path.relative(root, file)}: ${count} lines`);
  }
  assert.deepEqual(found, []);
});
