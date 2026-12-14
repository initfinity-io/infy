// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Releases are immutable once published, so nothing may add to one afterwards. Only the `release` job touches it.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const text = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
const jobsAt = text.indexOf('\njobs:\n');
const jobs = new Map();
let name = null;
for (const line of text.slice(jobsAt + 1).split('\n')) {
  const start = /^ {2}([a-z][a-z0-9-]*):\s*$/.exec(line);
  if (start) {
    name = start[1];
    jobs.set(name, []);
  } else if (name) jobs.get(name).push(line);
}

test('the workflow has the jobs this guard knows about', () => {
  for (const job of ['verify', 'binaries', 'smoke', 'release', 'npm', 'npm-libs', 'vscode'])
    assert.ok(jobs.has(job), job);
});

test('only the release job creates or edits a GitHub release', () => {
  for (const [job, lines] of jobs) {
    const touches = lines.filter(
      (line) => !line.trim().startsWith('#') && /\bgh release (create|upload|edit|delete)\b/.test(line),
    );
    if (job === 'release') assert.strictEqual(touches.length, 1, 'one gh release create');
    else assert.deepStrictEqual(touches, [], `${job} must not change a release`);
  }
});

test('the extension is packaged before the release and attached in the one create', () => {
  assert.match(jobs.get('verify').join('\n'), /vsce@[\d.]+ package/);
  assert.match(jobs.get('release').join('\n'), /dist\/vsix\/initfinity\.vsix/);
  assert.doesNotMatch(jobs.get('vscode').join('\n'), /vsce@[\d.]+ package/);
});
