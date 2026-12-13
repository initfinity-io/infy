// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clean, compare, compose, sections } from './release-notes.mjs';

const log = `# @initfinity/runtime

## 0.3.0

### Minor Changes

- a1b2c3: Add the retry budget.

## 0.2.1

### Patch Changes

- d4e5f6: Fix a loop limit.

## 0.2.0

### Minor Changes

- 111111: First.
`;

test('versions order with pre-releases before their release', () => {
  assert.equal(compare('0.1.0-rc.1', '0.1.0'), -1);
  assert.equal(compare('1.0.0', '0.9.9'), 1);
  assert.equal(compare('0.2.0', '0.2.0'), 0);
});

test('a changelog splits into its version sections', () => {
  assert.deepEqual(
    sections(log).map((s) => s.version),
    ['0.3.0', '0.2.1', '0.2.0'],
  );
});

test('notes hold only the versions since the previous release', () => {
  const notes = compose([{ name: '@initfinity/runtime', current: '0.3.0', since: '0.2.0', changelog: log }], '0.3.0');
  assert.match(notes, /Add the retry budget/);
  assert.match(notes, /Fix a loop limit/);
  assert.doesNotMatch(notes, /First\./);
});

test('a package with nothing new is left out, and the first release takes everything', () => {
  assert.match(
    compose([{ name: 'a', current: '0.3.0', since: '0.3.0', changelog: log }], '0.3.0'),
    /No package changelog/,
  );
  assert.match(compose([{ name: 'a', current: '0.3.0', since: undefined, changelog: log }], '0.3.0'), /First\./);
});

test('entries that only restate a version bump are dropped', () => {
  assert.equal(clean('### Patch Changes\n\n- Updated dependencies\n  - @initfinity/runtime@0.2.0'), '');
  assert.equal(clean('No changes in this release.'), '');
  assert.equal(
    clean('### Minor Changes\n\n- Add a thing.\n\n### Patch Changes\n\n- Updated dependencies\n  - a@1'),
    '### Minor Changes\n\n- Add a thing.',
  );
});
