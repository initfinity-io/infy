#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Publishes a packaged VS Code extension to the Visual Studio Marketplace and to Open VSX.
//   node scripts/release/publish-vscode.mjs <file.vsix> [--dry-run]
//   node scripts/release/publish-vscode.mjs --channel      (prints --pre-release or nothing)
// The Marketplace takes only a plain x.y.z version, so the channel follows the convention VS Code recommends: an
// odd minor version is a pre-release and an even minor version is a release.
// Neither registry needs a stored secret: with `id-token: write` on the job and this workflow registered as a trusted
// publisher, `vsce publish --oidc` and `ovsx publish --trusted-publishing` swap the job's GitHub token for a short-lived
// one. A VSCE_PAT or OVSX_PAT, when set, takes precedence. A registry with no credential is skipped with a warning, and
// so is Open VSX until it lists this workflow. A version that is already published is skipped, so a release can be run
// again.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VSCE = '@vscode/vsce@4.1.0';
export const OVSX = 'ovsx@1.5.0';

/** True for an odd minor version; throws unless the version is a plain `x.y.z`. */
export function isPreRelease(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) throw new Error(`"${version}" is not a plain x.y.z version, which the Marketplace requires`);
  return Number(m[2]) % 2 === 1;
}

/** True when the job can ask GitHub for an OIDC token, which is when it has `id-token: write`. */
export const canUseOidc = (env) => Boolean(env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN);

/** What to run for each registry. A token travels in the environment, never on the command line. */
export function publishCommands(file, version, env) {
  const pre = isPreRelease(version) ? ['--pre-release'] : [];
  return [
    {
      registry: 'Visual Studio Marketplace',
      ready: Boolean(env.VSCE_PAT) || canUseOidc(env),
      missing: 'VSCE_PAT is not set and the job cannot request an OIDC token (it needs `id-token: write`)',
      args: [
        '--yes',
        '--ignore-scripts',
        VSCE,
        'publish',
        '--packagePath',
        file,
        ...(env.VSCE_PAT ? [] : ['--oidc']),
        ...pre,
      ],
      env: env.VSCE_PAT ? { VSCE_PAT: env.VSCE_PAT } : {},
    },
    {
      registry: 'Open VSX',
      ready: Boolean(env.OVSX_PAT) || canUseOidc(env),
      missing: 'OVSX_PAT is not set and the job cannot request an OIDC token (it needs `id-token: write`)',
      args: [
        '--yes',
        '--ignore-scripts',
        OVSX,
        'publish',
        file,
        ...(env.OVSX_PAT ? [] : ['--trusted-publishing']),
        ...pre,
      ],
      env: env.OVSX_PAT ? { OVSX_PAT: env.OVSX_PAT } : {},
    },
  ];
}

/** Both registries reject a second upload of the same version with a message that says so. */
export const alreadyPublished = (output) => /already exists|is already published|version .* exists/i.test(output);

/** What Open VSX answers when this workflow is not a trusted publisher of the extension. */
export const notRegistered = (output) => /no trusted publisher matches/i.test(output);

export function publishAll(file, version, { env = process.env, dryRun = false, run, log = console.log } = {}) {
  const exec =
    run ?? ((args, extraEnv) => spawnSync('npx', args, { encoding: 'utf8', env: { ...process.env, ...extraEnv } }));
  const results = [];
  for (const c of publishCommands(file, version, env)) {
    if (!c.ready) {
      log(`::warning::${c.missing}, so ${c.registry} was skipped`);
      results.push({ registry: c.registry, outcome: 'skipped: no token' });
      continue;
    }
    if (dryRun) {
      log(`would publish ${path.basename(file)} to ${c.registry}`);
      results.push({ registry: c.registry, outcome: 'dry run' });
      continue;
    }
    const r = exec(c.args, c.env);
    const output = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    if (r.status === 0) results.push({ registry: c.registry, outcome: 'published' });
    else if (alreadyPublished(output)) results.push({ registry: c.registry, outcome: 'skipped: already published' });
    else if (notRegistered(output)) {
      log(`::warning::${c.registry} does not list this workflow as a trusted publisher, so it was skipped`);
      results.push({ registry: c.registry, outcome: 'skipped: not a trusted publisher' });
    } else throw new Error(`Publishing to ${c.registry} failed:\n${output}`);
  }
  return results;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const { version } = JSON.parse(readFileSync(path.join(root, 'packages/vscode/package.json'), 'utf8'));
  // `--channel` prints the flag `vsce package` needs, because the channel is recorded in the VSIX itself.
  if (process.argv[2] === '--channel') {
    console.log(isPreRelease(version) ? '--pre-release' : '');
    process.exit(0);
  }
  const file = process.argv[2];
  if (!file || file.startsWith('--')) throw new Error('usage: publish-vscode.mjs <file.vsix> [--dry-run] | --channel');
  for (const r of publishAll(path.resolve(file), version, { dryRun: process.argv.includes('--dry-run') }))
    console.log(`${r.registry}: ${r.outcome}`);
}
