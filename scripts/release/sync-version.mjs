#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// `changeset version` bumps package.json files but not the version the CLI reports about itself. This copies
// packages/cli/package.json's version into src/version.ts and server.json (the MCP Registry listing). `--check` only
// compares.
//   node scripts/release/sync-version.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const version = JSON.parse(readFileSync(`${root}packages/cli/package.json`, 'utf8')).version;
const targets = [
  ['packages/cli/src/version.ts', (text) => text.replace(/CLI_VERSION = '[^']*'/, `CLI_VERSION = '${version}'`)],
  ['server.json', (text) => text.replace(/"version": "[^"]*"/g, `"version": "${version}"`)],
];
for (const [file, update] of targets) {
  const text = readFileSync(root + file, 'utf8');
  const next = update(text);
  if (next === text) continue;
  if (process.argv.includes('--check')) {
    console.error(`${file} does not match packages/cli/package.json (${version}); run pnpm version-packages`);
    process.exitCode = 1;
  } else {
    writeFileSync(root + file, next);
    console.log(`${file} is now ${version}`);
  }
}
