// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import assert from 'node:assert';
import { test } from 'node:test';
import {
  alreadyPublished,
  canUseOidc,
  isPreRelease,
  notRegistered,
  publishAll,
  publishCommands,
} from './publish-vscode.mjs';

const quiet = () => {};

test('an odd minor version is a pre-release, an even one is a release', () => {
  assert.strictEqual(isPreRelease('0.1.0'), true);
  assert.strictEqual(isPreRelease('0.2.3'), false);
  assert.strictEqual(isPreRelease('1.3.0'), true);
});

test('a version the Marketplace would refuse is rejected before anything is published', () => {
  for (const v of ['0.1.0-rc.1', '1.0', 'v1.0.0', '']) assert.throws(() => isPreRelease(v), /plain x\.y\.z/);
});

test('the pre-release flag reaches both registries, and tokens stay out of the arguments', () => {
  const cmds = publishCommands('/tmp/a.vsix', '0.1.0', { VSCE_PAT: 'secret-1', OVSX_PAT: 'secret-2' });
  assert.strictEqual(cmds.length, 2);
  for (const c of cmds) {
    assert.ok(c.args.includes('--pre-release'));
    assert.ok(!c.args.some((a) => a.startsWith('secret')));
  }
  assert.ok(!publishCommands('/tmp/a.vsix', '0.2.0', {})[0].args.includes('--pre-release'));
});

const OIDC_ENV = { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.test/token', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 't' };

test('both registries use trusted publishing when there is no token and the job can request an OIDC one', () => {
  assert.strictEqual(canUseOidc(OIDC_ENV), true);
  assert.strictEqual(canUseOidc({ ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.test/token' }), false);
  const [marketplace, openVsx] = publishCommands('/tmp/a.vsix', '0.1.0', OIDC_ENV);
  assert.strictEqual(marketplace.ready, true);
  assert.ok(marketplace.args.includes('--oidc'));
  assert.deepStrictEqual(marketplace.env, {});
  assert.strictEqual(openVsx.ready, true);
  assert.ok(openVsx.args.includes('--trusted-publishing'));
  assert.deepStrictEqual(openVsx.env, {});
});

test('a Marketplace token wins over trusted publishing', () => {
  const [marketplace] = publishCommands('/tmp/a.vsix', '0.1.0', { ...OIDC_ENV, VSCE_PAT: 'secret-1' });
  assert.ok(!marketplace.args.includes('--oidc'));
  assert.deepStrictEqual(marketplace.env, { VSCE_PAT: 'secret-1' });
});

test('an Open VSX token wins over trusted publishing', () => {
  const [, openVsx] = publishCommands('/tmp/a.vsix', '0.1.0', { ...OIDC_ENV, OVSX_PAT: 'secret-2' });
  assert.ok(!openVsx.args.includes('--trusted-publishing'));
  assert.deepStrictEqual(openVsx.env, { OVSX_PAT: 'secret-2' });
});

test('Open VSX is skipped with a warning until it lists the workflow; other refusals stop the release', () => {
  const refusal = 'No trusted publisher matches the presented token\nCheck the trusted publishers registered for ...';
  assert.ok(notRegistered(refusal));
  const run = (args) =>
    args.includes('--trusted-publishing')
      ? { status: 1, stdout: '', stderr: refusal }
      : { status: 0, stdout: '', stderr: '' };
  const lines = [];
  const out = publishAll('/tmp/a.vsix', '0.1.0', { env: OIDC_ENV, run, log: (line) => lines.push(line) });
  assert.deepStrictEqual(
    out.map((r) => r.outcome),
    ['published', 'skipped: not a trusted publisher'],
  );
  assert.ok(lines.some((line) => line.startsWith('::warning::Open VSX')));
  const down = () => ({ status: 1, stdout: '', stderr: 'The registry did not return a publishing token.' });
  assert.throws(() => publishAll('/tmp/a.vsix', '0.1.0', { env: OIDC_ENV, run: down, log: quiet }), /did not return/);
});

test('with an OIDC token and no PATs, both registries publish without a secret', () => {
  const calls = [];
  const run = (args) => (calls.push(args), { status: 0, stdout: '', stderr: '' });
  const out = publishAll('/tmp/a.vsix', '0.1.0', { env: OIDC_ENV, run, log: quiet });
  assert.deepStrictEqual(
    out.map((r) => r.outcome),
    ['published', 'published'],
  );
  assert.strictEqual(calls.length, 2);
  assert.ok(calls[0].includes('--oidc'));
  assert.ok(calls[1].includes('--trusted-publishing'));
});

test('a registry without a token is skipped and the other one still publishes', () => {
  const calls = [];
  const run = (args) => (calls.push(args), { status: 0, stdout: '', stderr: '' });
  const out = publishAll('/tmp/a.vsix', '0.1.0', { env: { OVSX_PAT: 'x' }, run, log: quiet });
  assert.deepStrictEqual(
    out.map((r) => r.outcome),
    ['skipped: no token', 'published'],
  );
  assert.strictEqual(calls.length, 1);
});

test('a version that is already published is skipped; any other failure stops the release', () => {
  assert.ok(alreadyPublished('Error: Extension initfinity.initfinity-vscode v0.1.0 already exists.'));
  const env = { VSCE_PAT: 'a', OVSX_PAT: 'b' };
  const dup = () => ({ status: 1, stdout: '', stderr: 'version 0.1.0 already exists' });
  assert.ok(publishAll('/tmp/a.vsix', '0.1.0', { env, run: dup }).every((r) => r.outcome.includes('already')));
  const bad = () => ({ status: 1, stdout: '', stderr: 'Unauthorized' });
  assert.throws(() => publishAll('/tmp/a.vsix', '0.1.0', { env, run: bad }), /Unauthorized/);
});

test('a dry run publishes nothing', () => {
  const run = () => assert.fail('must not run');
  const out = publishAll('/tmp/a.vsix', '0.1.0', {
    env: { VSCE_PAT: 'a', OVSX_PAT: 'b' },
    dryRun: true,
    run,
    log: quiet,
  });
  assert.ok(out.every((r) => r.outcome === 'dry run'));
});
