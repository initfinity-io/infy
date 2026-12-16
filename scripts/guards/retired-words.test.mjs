// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Words the project no longer uses in what people read first. See docs/STYLE.md.
import assert from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const RETIRED = /\b(ultimate|powerful|high-performance|massive)\b/i;

function* readmes(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.vscode-test', 'docs-site', 'dist'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* readmes(full);
    else if (/^README\.md$/i.test(entry.name) || (dir === root && /\.md$/.test(entry.name))) yield full;
  }
}

test('READMEs and package descriptions avoid the retired words', () => {
  const hits = [];
  for (const file of readmes(root)) {
    const text = readFileSync(file, 'utf8');
    if (path.relative(root, file) !== path.join('docs', 'STYLE.md') && RETIRED.test(text))
      hits.push(path.relative(root, file));
  }
  for (const dir of readdirSync(path.join(root, 'packages'))) {
    const pkg = JSON.parse(readFileSync(path.join(root, 'packages', dir, 'package.json'), 'utf8'));
    if (RETIRED.test(pkg.description ?? '')) hits.push(`packages/${dir}/package.json`);
  }
  assert.deepStrictEqual(hits, []);
});
