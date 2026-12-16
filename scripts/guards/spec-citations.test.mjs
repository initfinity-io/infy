// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// The engine spec is not published, so a pointer such as "(section 21.2)" cannot be followed. Say the thing instead.
// A citation of a published standard ("RFC 8949, section 4.2") is fine and is allowed by name.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const CITATION = /\b[Ss]ections? \d+(?:\.\d+)*|§/;
const PUBLISHED = /\b(?:RFC|ISO|IEEE|ECMA|POSIX|Apache-2\.0)\b/;

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist' && !entry.name.startsWith('.')) yield* files(full);
    } else if (/\.(ts|js|mjs|json|fdl)$/.test(entry.name)) yield full;
  }
}

test('no source, test, or corpus name points at an unpublished spec section', () => {
  const found = [];
  for (const file of files(path.join(root, 'packages'))) {
    const rel = path.relative(root, file);
    if (CITATION.test(rel)) found.push(rel);
    for (const [i, line] of readFileSync(file, 'utf8').split('\n').entries())
      if (CITATION.test(line) && !PUBLISHED.test(line)) found.push(`${rel}:${i + 1}`);
  }
  assert.deepEqual(found, []);
});

test('the pattern catches the forms the engine spec used', () => {
  for (const sample of ['(section 21.2)', 'see section 4', 'Sections 3.1 and 3.2', '§21'])
    assert.ok(CITATION.test(sample), sample);
  assert.ok(!CITATION.test('a marked section for a Markdown file'));
});
