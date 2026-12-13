#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// `changeset version` bumps package.json files but not the version the CLI reports about itself. This copies
// packages/cli/package.json's version into src/version.ts. `--check` only compares (the release workflow already
// does, through check-version.mjs).
//   node scripts/release/sync-version.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const file = `${root}packages/cli/src/version.ts`;
const version = JSON.parse(readFileSync(`${root}packages/cli/package.json`, 'utf8')).version;
const text = readFileSync(file, 'utf8');
const next = text.replace(/CLI_VERSION = '[^']*'/, `CLI_VERSION = '${version}'`);
if (process.argv.includes('--check')) {
  if (next !== text) {
    console.error(`src/version.ts does not match packages/cli/package.json (${version}); run pnpm version-packages`);
    process.exit(1);
  }
} else if (next !== text) {
  writeFileSync(file, next);
  console.log(`CLI_VERSION is now ${version}`);
}
