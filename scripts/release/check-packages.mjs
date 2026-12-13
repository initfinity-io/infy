#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Lints every packed tarball in a folder with publint (exports, files, and field mistakes) and Are the Types Wrong
// (type resolution). The packages are ESM-only, so the esm-only profile skips the CommonJS resolutions they do not claim.
//   node scripts/release/check-packages.mjs <folder with .tgz files>
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const bin = (name) => path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);

/** Runs one checker on one tarball; true when it passed. */
function run(tool, args, file) {
  console.log(`\n${tool}: ${path.basename(file)}`);
  const { status, error } = spawnSync(bin(tool), [...args, file], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (error) throw error;
  return status === 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('usage: check-packages.mjs <folder>');
  const dir = path.resolve(process.argv[2]);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.tgz'))
    .sort()
    .map((f) => path.join(dir, f));
  if (!files.length) throw new Error(`No .tgz files in ${dir}`);
  const failed = [];
  for (const file of files) {
    // --strict makes publint warnings fail too; a suggestion alone does not.
    if (!run('publint', ['run', '--strict', '--pack', 'false'], file)) failed.push(`publint ${path.basename(file)}`);
    if (!run('attw', ['--profile', 'esm-only', '--no-emoji'], file)) failed.push(`attw ${path.basename(file)}`);
  }
  if (failed.length) {
    console.error(`\n${failed.length} check(s) failed:\n${failed.map((f) => '  ' + f).join('\n')}`);
    process.exit(1);
  }
  console.log(`\nchecked ${files.length} package(s)`);
}
