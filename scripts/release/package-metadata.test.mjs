// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// npm search, the "report a bug" link, and bundler tree shaking all read these fields, so every package needs them.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const packages = fileURLToPath(new URL('../../packages', import.meta.url));
const manifests = readdirSync(packages).map((dir) => ({
  dir,
  pkg: JSON.parse(readFileSync(path.join(packages, dir, 'package.json'), 'utf8')),
}));

test('every package has keywords and a bug tracker', () => {
  for (const { dir, pkg } of manifests) {
    assert.ok(pkg.keywords?.length >= 3, `${dir}: keywords`);
    assert.equal(pkg.bugs?.url, 'https://github.com/initfinity-io/infy/issues', `${dir}: bugs.url`);
  }
});

test('every published library has an author and says whether importing it has side effects', () => {
  for (const { dir, pkg } of manifests.filter(({ pkg }) => !pkg.private)) {
    assert.equal(pkg.author?.name, 'Magos Holdings, LLC', `${dir}: author`);
    assert.ok(pkg.sideEffects === false || Array.isArray(pkg.sideEffects), `${dir}: sideEffects`);
  }
});

test('the staged npm manifest names the server for the MCP Registry', () => {
  assert.match(
    readFileSync(new URL('stage-npm.mjs', import.meta.url), 'utf8'),
    /mcpName: 'io\.github\.initfinity-io\/infy'/,
  );
});

test('the staged npm manifest has a bug tracker too', () => {
  assert.match(
    readFileSync(new URL('stage-npm.mjs', import.meta.url), 'utf8'),
    /bugs: \{ url: 'https:\/\/github\.com\/initfinity-io\/infy\/issues' \}/,
  );
});
