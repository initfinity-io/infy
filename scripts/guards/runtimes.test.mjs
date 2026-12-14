// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// The Node versions we claim, the versions we test, and the versions the packages require must agree.
import assert from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(new URL(file, new URL(`file://${root}`)), 'utf8');

const rootEngine = JSON.parse(read('package.json')).engines.node;
const minimum = Number(/>=\s*(\d+)/.exec(rootEngine)?.[1]);
const matrix = JSON.parse(/node: (\[[\d, ]+\])/.exec(read('.github/workflows/ci.yml'))?.[1] ?? 'null');

test('the root declares a Node floor and CI tests it', () => {
  assert.ok(minimum >= 22, `engines.node is ${rootEngine}`);
  assert.ok(
    Array.isArray(matrix) && matrix.includes(minimum),
    `CI matrix ${JSON.stringify(matrix)} lacks Node ${minimum}`,
  );
});

test('every package requires the same Node as the root', () => {
  for (const dir of readdirSync(new URL('packages', new URL(`file://${root}`)))) {
    const pkg = JSON.parse(read(`packages/${dir}/package.json`));
    if (pkg.engines?.node === undefined) continue;
    assert.strictEqual(pkg.engines.node, rootEngine, `${dir} engines.node`);
  }
});

test('.nvmrc names a tested Node major', () => {
  const major = Number(read('.nvmrc').trim());
  assert.ok(matrix.includes(major), `.nvmrc says ${major}; CI tests ${JSON.stringify(matrix)}`);
});

test('the README names every tested Node major', () => {
  const readme = read('README.md');
  const row = /\| Node\.js ([^|]*)\|/.exec(readme)?.[1] ?? '';
  for (const major of matrix)
    assert.match(row, new RegExp(`\\b${major}\\b`), `README runtime table lacks Node ${major}`);
});

test('the dev container uses the Node in .nvmrc', () => {
  const major = read('.nvmrc').trim();
  assert.match(read('.devcontainer/devcontainer.json'), new RegExp(`typescript-node:[^"]*-${major}-`));
});
