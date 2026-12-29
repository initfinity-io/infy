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

test('server.json lists the published package under the name and version the MCP Registry checks', () => {
  const server = JSON.parse(readFileSync(path.join(packages, '../server.json'), 'utf8'));
  const { version } = manifests.find(({ dir }) => dir === 'cli').pkg;
  const mcpName = /mcpName: '([^']+)'/.exec(readFileSync(new URL('stage-npm.mjs', import.meta.url), 'utf8'))?.[1];
  assert.equal(mcpName, 'io.github.initfinity-io/infy');
  assert.equal(server.name, mcpName);
  assert.equal(server.version, version);
  assert.deepEqual(
    server.packages.map((p) => [p.identifier, p.version]),
    [['initfinity', version]],
  );
  assert.ok(server.description.length <= 100, 'the registry allows 100 characters');
});

test('the staged npm manifest has a bug tracker too', () => {
  assert.match(
    readFileSync(new URL('stage-npm.mjs', import.meta.url), 'utf8'),
    /bugs: \{ url: 'https:\/\/github\.com\/initfinity-io\/infy\/issues' \}/,
  );
});
