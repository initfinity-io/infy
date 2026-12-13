// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// A package's public API is what its entry points name. `export *` would publish whatever a module happens to export.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('no entry point uses `export *`', () => {
  const found = [];
  for (const pkg of readdirSync(path.join(root, 'packages'))) {
    const manifest = JSON.parse(readFileSync(path.join(root, 'packages', pkg, 'package.json'), 'utf8'));
    for (const target of Object.values(manifest.exports ?? {})) {
      const file = typeof target === 'string' ? target : (target.import ?? target.default);
      if (typeof file !== 'string' || !file.startsWith('./dist/')) continue;
      const src = path.join(root, 'packages', pkg, file.replace('./dist/', 'src/').replace(/\.js$/, '.ts'));
      let text;
      try {
        text = readFileSync(src, 'utf8');
      } catch {
        continue;
      }
      if (/^\s*export\s+\*/m.test(text)) found.push(path.relative(root, src));
    }
  }
  assert.deepEqual(found, []);
});
