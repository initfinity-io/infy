#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Packs the libraries and the npm package into a temporary folder, then lints them with check-packages.mjs.
// The workspace must already be built.
//   pnpm check:packages
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const node = (script, ...args) =>
  execFileSync(process.execPath, [path.join(scripts, script), ...args], { stdio: 'inherit' });

const out = mkdtempSync(path.join(tmpdir(), 'infy-check-'));
try {
  node('pack-libs.mjs', path.join(out, 'libs'));
  node('stage-npm.mjs', path.join(out, 'npm'));
  execFileSync('npm', ['pack', '--pack-destination', path.join(out, 'libs'), '--silent'], {
    cwd: path.join(out, 'npm'),
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  node('check-packages.mjs', path.join(out, 'libs'));
} finally {
  rmSync(out, { recursive: true, force: true });
}
