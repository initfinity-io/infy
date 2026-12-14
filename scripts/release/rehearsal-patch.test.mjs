// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { THROWAWAY_PUBLIC_KEY, patchKeys, patchWorkflow, rehearsalVersion } from './rehearsal-patch.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

test('the version is a prerelease that cannot collide with a real tag', () => {
  assert.strictEqual(rehearsalVersion('2'), '0.1.0-rehearsal.2');
  for (const bad of [undefined, '', '0', 'x', '1.2']) assert.throws(() => rehearsalVersion(bad));
});

test('the key is replaced in the real file, and only the key', () => {
  const before = read('packages/cli/src/release-keys.ts');
  const after = patchKeys(before, THROWAWAY_PUBLIC_KEY);
  assert.ok(after.includes(THROWAWAY_PUBLIC_KEY));
  assert.strictEqual(after.split('\n').length, before.split('\n').length);
});

// On a rehearsal branch the patch has already been applied to the real workflow, so there is nothing left to match.
const patched = /npm publish .* --dry-run/.test(read('.github/workflows/release.yml'));

test('every publish step in the real workflow becomes a dry run, and provenance is dropped from npm', {
  skip: patched,
}, () => {
  const out = patchWorkflow(read('.github/workflows/release.yml'));
  assert.match(out, /npm publish "\.\/pack\/initfinity-\$VERSION\.tgz" --access public --tag "\$tag" --dry-run/);
  assert.match(out, /publish-libs\.mjs libs --dry-run/);
  assert.match(out, /publish-vscode\.mjs vsix\/initfinity\.vsix --dry-run/);
  assert.doesNotMatch(out, /--provenance/);
});

test('a workflow that no longer matches fails loudly', () => {
  assert.throws(() => patchWorkflow('name: Release\n'), /rehearsal-patch/);
});
