// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import assert from 'node:assert';
import { test } from 'node:test';
import {
  hasChangeset,
  hasVersionBump,
  labelDescription,
  needsChangeset,
  packageLabels,
  sizeLabel,
  titleProblem,
} from './pr-checks.mjs';

test('conventional titles pass', () => {
  for (const title of [
    'fix: report the missing file',
    'feat(cli): add --json',
    'chore(deps)!: drop Node 20',
    'docs: x',
  ]) {
    assert.strictEqual(titleProblem(title), null, title);
  }
});

test('other titles are explained', () => {
  for (const title of ['Update stuff', 'fix:no space', 'Fix: capital', 'feat(CLI): caps scope', 'wip', 'fix: ']) {
    assert.match(titleProblem(title) ?? '', /type: subject/, title);
  }
  assert.match(titleProblem(`fix: ${'a'.repeat(100)}`) ?? '', /100 characters/);
});

test('package labels follow the paths', () => {
  assert.deepStrictEqual(packageLabels(['packages/cli/src/a.ts', 'packages/fdl/x.ts', 'README.md']), [
    'pkg: cli',
    'pkg: fdl',
  ]);
  assert.deepStrictEqual(packageLabels(['docs/a.md']), []);
});

test('size labels', () => {
  assert.strictEqual(sizeLabel(0), 'size/XS');
  assert.strictEqual(sizeLabel(10), 'size/S');
  assert.strictEqual(sizeLabel(249), 'size/M');
  assert.strictEqual(sizeLabel(999), 'size/L');
  assert.strictEqual(sizeLabel(1000), 'size/XL');
});

test('a changeset is needed for source changes only', () => {
  assert.strictEqual(needsChangeset(['packages/cli/src/run.ts']), true);
  assert.strictEqual(needsChangeset(['packages/cli/src/run.test.ts']), false);
  assert.strictEqual(needsChangeset(['packages/vscode/test/e2e/suite.cjs']), false);
  assert.strictEqual(needsChangeset(['docs/a.md', 'README.md', '.github/workflows/ci.yml']), false);
});

test('the changeset folder README is not a changeset', () => {
  assert.strictEqual(hasChangeset(['.changeset/README.md']), false);
  assert.strictEqual(hasChangeset(['.changeset/quiet-owls-sing.md']), true);
});

const bump = (version, changelog, pkg = 'cli') => [
  {
    filename: `packages/${pkg}/package.json`,
    patch: `@@ -1,6 +1,6 @@\n-  "version": "0.9.0",\n+  "version": "${version}",`,
  },
  { filename: `packages/${pkg}/CHANGELOG.md`, patch: `@@ -1,5 +1,11 @@\n # @initfinity/${pkg}\n \n${changelog}` },
];

test('a version bump with its changelog entry stands in for a changeset', () => {
  assert.strictEqual(hasVersionBump(bump('0.10.0', '+## 0.10.0\n+\n+### Minor Changes\n+\n+- Fewer tools.')), true);
});

test('a version bump without a described change does not', () => {
  assert.strictEqual(hasVersionBump(bump('0.10.0', '+## 0.10.0\n+\n+No changes in this release.')), false);
  const dependencies = '+## 0.10.0\n+\n+- Updated dependencies\n+  - @initfinity/runtime@0.10.0';
  assert.strictEqual(hasVersionBump(bump('0.10.0', dependencies)), false);
  const siblings = '+## 0.10.0\n+\n+### Patch Changes\n+\n+- @initfinity/runtime@0.10.0';
  assert.strictEqual(hasVersionBump(bump('0.10.0', siblings, 'toolchain')), false);
  assert.strictEqual(hasVersionBump(bump('0.10.0', '+## 0.9.9\n+\n+- Fewer tools.')), false);
  assert.strictEqual(hasVersionBump([bump('0.10.0', '')[0]]), false);
  assert.strictEqual(hasVersionBump([bump('0.10.0', '+## 0.10.0\n+\n+- Fewer tools.')[1]]), false);
});

test('the changelog entry must belong to the package that was bumped', () => {
  const [manifest] = bump('0.10.0', '', 'cli');
  const [, changelog] = bump('0.10.0', '+## 0.10.0\n+\n+- Fewer tools.', 'sdk');
  assert.strictEqual(hasVersionBump([manifest, changelog]), false);
});

test('labelDescription matches the text the settings script sets', () => {
  assert.strictEqual(labelDescription('size/M'), 'Lines changed in the pull request');
  assert.strictEqual(labelDescription('pkg: cli'), 'The infy command line');
  assert.strictEqual(labelDescription('pkg: vscode'), 'VS Code extension');
  assert.strictEqual(labelDescription('pkg: node-api'), 'Package @initfinity/node-api');
});
