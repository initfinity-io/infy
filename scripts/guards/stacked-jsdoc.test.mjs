// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Two doc comments in a row mean one has drifted from its declaration: editors show only the second.
// A file header is fine as long as a blank line follows it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const STACKED = /\/\*\*(?:(?!\*\/)[\s\S])*\*\/[ \t]*\r?\n[ \t]*\/\*\*/g;

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist' && !entry.name.startsWith('.')) yield* sources(full);
    } else if (/\.(ts|js|mjs)$/.test(entry.name)) yield full;
  }
}

test('no doc comment is stacked on another', () => {
  const found = [];
  for (const file of [...sources(path.join(root, 'packages')), ...sources(path.join(root, 'scripts'))]) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(STACKED))
      found.push(`${path.relative(root, file)}:${text.slice(0, match.index).split('\n').length}`);
  }
  assert.deepEqual(found, []);
});

// A formatter can move a doc comment that sits before a member onto the end of the member before it,
// where it documents the wrong thing: `a: string /** About b. */;`
const TRAILING = /\*\/[ \t]*[;,]/;

test('no doc comment trails the member before the one it describes', () => {
  const found = [];
  for (const file of [...sources(path.join(root, 'packages')), ...sources(path.join(root, 'scripts'))]) {
    if (file.endsWith('.test.ts') || file.endsWith('.test.mjs') || file.endsWith('schema.ts')) continue;
    for (const [i, line] of readFileSync(file, 'utf8').split('\n').entries())
      if (/\S\s*\/\*\* /.test(line) && TRAILING.test(line)) found.push(`${path.relative(root, file)}:${i + 1}`);
  }
  assert.deepEqual(found, []);
});
