// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// The extension is TypeScript. The only JavaScript left in the package is the bundle script and the e2e harness,
// which VS Code and Node load directly; anything else should be a .ts file under src.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const pkg = fileURLToPath(new URL('../../packages/vscode', import.meta.url));
const ALLOWED = new Set(['scripts/bundle.mjs', 'test/e2e/run.mjs', 'test/e2e/suite.cjs']);

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', 'dist', 'fixture'].includes(entry.name) && !entry.name.startsWith('.')) yield* files(full);
    } else yield path.relative(pkg, full).split(path.sep).join('/');
  }
}

test('the extension has no JavaScript source outside the bundle script and the e2e harness', () => {
  const js = [...files(pkg)].filter((f) => /\.(c|m)?js$/.test(f) && !ALLOWED.has(f));
  assert.deepStrictEqual(js, []);
});
