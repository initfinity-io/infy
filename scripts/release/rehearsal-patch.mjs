#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Turns a checkout into a release rehearsal for a throwaway repository: a throwaway signing key, a throwaway version,
// and no real publishing. The real repository must never carry these edits, so this refuses to run anywhere but on a
// branch named `rehearsal/*`.
//   git switch -c rehearsal/1
//   node scripts/release/rehearsal-patch.mjs 1 [--public-key <minisign public key>]
//   git commit -am "Rehearsal 1" && git tag v0.1.0-rehearsal.1
// Then push the branch and the tag to the sandbox repository, never to `infy`.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The public half of the throwaway key whose secret is `MINISIGN_SECRET_KEY` in the sandbox `release` environment. */
export const THROWAWAY_PUBLIC_KEY = 'RWQ3t95vcnHxnisvyhZfs49FgEDRfCK/rLlrldwG4IyFePiwZn1KY0I7';
const KEY = /'RW[A-Za-z0-9+/=]{54}'/;

export function rehearsalVersion(n) {
  if (!/^[1-9]\d*$/.test(n ?? '')) throw new Error('usage: rehearsal-patch.mjs <n> [--public-key <key>]');
  return `0.1.0-rehearsal.${n}`;
}

/** Swaps the first release key in release-keys.ts for the throwaway key. */
export function patchKeys(text, key) {
  if (!KEY.test(text)) throw new Error('No release key found in release-keys.ts');
  return text.replace(KEY, `'${key}'`);
}

/** Makes the npm and extension publish steps dry runs. Each replacement must match exactly once. */
export function patchWorkflow(text) {
  const edits = [
    [
      /(npm publish "\.\/pack\/initfinity-\$VERSION\.tgz" --access public) --provenance( --tag "\$tag")/,
      '$1$2 --dry-run',
    ],
    [/(node scripts\/release\/publish-libs\.mjs libs)\s*$/m, '$1 --dry-run'],
    [/(node scripts\/release\/publish-vscode\.mjs vsix\/initfinity\.vsix)\s*$/m, '$1 --dry-run'],
  ];
  let out = text;
  for (const [pattern, replacement] of edits) {
    if (!pattern.test(out)) throw new Error(`The release workflow changed; update rehearsal-patch.mjs (${pattern})`);
    out = out.replace(pattern, replacement);
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const branch = execFileSync('git', ['-C', root, 'branch', '--show-current'], { encoding: 'utf8' }).trim();
  if (!branch.startsWith('rehearsal/'))
    throw new Error(`Refusing to run on "${branch}": use a branch named rehearsal/<n>.`);
  const version = rehearsalVersion(process.argv[2]);
  const at = process.argv.indexOf('--public-key');
  const key = at > 0 ? process.argv[at + 1] : THROWAWAY_PUBLIC_KEY;
  const edit = (file, fn) => {
    const full = `${root}${file}`;
    writeFileSync(full, fn(readFileSync(full, 'utf8')));
  };
  edit('packages/cli/src/release-keys.ts', (t) => patchKeys(t, key));
  edit('.github/workflows/release.yml', patchWorkflow);
  edit('packages/cli/package.json', (t) => t.replace(/"version": "[^"]+"/, `"version": "${version}"`));
  edit('packages/cli/src/version.ts', (t) => t.replace(/CLI_VERSION = '[^']*'/, `CLI_VERSION = '${version}'`));
  console.log(`Rehearsal ${version} is ready. Commit it, tag v${version}, and push to the sandbox only.`);
}
