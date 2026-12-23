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

test('nothing runs before the tag signature is checked against the keys on the default branch', () => {
  const verify = jobs.get('verify');
  const steps = verify.filter((line) => /^ {6}- /.test(line));
  assert.match(steps[0], /actions\/checkout@/);
  assert.match(steps[1], /name: Tag is signed by a key in \.github\/allowed_signers/);
  const body = verify.join('\n');
  assert.match(body, /git show "origin\/\$\{DEFAULT_BRANCH\}:\.github\/allowed_signers"/);
  assert.match(body, /gpg\.ssh\.allowedSignersFile="\$RUNNER_TEMP\/allowed_signers" verify-tag/);
});

test('every other job waits on verify, directly or through another job', () => {
  for (const [job, lines] of jobs) {
    if (job === 'verify') continue;
    assert.match(lines.join('\n'), /^ {4}needs: /m, `${job} has no needs`);
  }
});

test('the allowed signers file lists at least one SSH key for git signatures', () => {
  const signers = readFileSync(new URL('../../.github/allowed_signers', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('#'));
  assert.ok(signers.length > 0);
  for (const line of signers) assert.match(line, /^\S+ namespaces="git" ssh-(ed25519|rsa) [A-Za-z0-9+/=]+$/);
});
