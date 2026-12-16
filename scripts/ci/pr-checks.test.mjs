// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import assert from 'node:assert';
import { test } from 'node:test';
import {
  hasChangeset,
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

test('labelDescription matches the text the settings script sets', () => {
  assert.strictEqual(labelDescription('size/M'), 'Lines changed in the pull request');
  assert.strictEqual(labelDescription('pkg: cli'), 'The infy command line');
  assert.strictEqual(labelDescription('pkg: vscode'), 'VS Code extension');
  assert.strictEqual(labelDescription('pkg: node-api'), 'Package @initfinity/node-api');
});
