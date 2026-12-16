// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// `as unknown as T` switches the type checker off; fix the type, or narrow with a guard, instead.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const DOUBLE_CAST = /\bas\s+unknown\s+as\b/;

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', 'dist', 'testing'].includes(entry.name) && !entry.name.startsWith('.'))
        yield* sources(full);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$|^testing\.ts$/.test(entry.name)) yield full;
  }
}

test('the pattern matches a double cast and nothing else', () => {
  assert.ok(DOUBLE_CAST.test('x as unknown as Y'));
  assert.ok(DOUBLE_CAST.test('x as\n unknown as Y'));
  assert.ok(!DOUBLE_CAST.test('const a: unknown = b; a as Y'));
});

test('no shipped source uses `as unknown as`', () => {
  const found = [];
  for (const file of sources(path.join(root, 'packages'))) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (DOUBLE_CAST.test(line)) found.push(`${path.relative(root, file)}:${i + 1}`);
      });
  }
  assert.deepEqual(found, []);
});
