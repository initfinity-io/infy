// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Prints the coverage of every package as a Markdown table, from the json-summary reports `pnpm coverage` writes.
// In CI the output goes to the job summary.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rows = [];
for (const pkg of readdirSync(path.join(root, 'packages')).sort()) {
  const file = path.join(root, 'packages', pkg, 'coverage', 'coverage-summary.json');
  if (!existsSync(file)) continue;
  const t = JSON.parse(readFileSync(file, 'utf8')).total;
  const pct = (k) => `${t[k].pct}%`;
  rows.push(`| ${pkg} | ${pct('lines')} | ${pct('statements')} | ${pct('functions')} | ${pct('branches')} |`);
}
console.log('## Test coverage\n');
console.log('| Package | Lines | Statements | Functions | Branches |\n|---|---|---|---|---|');
console.log(rows.join('\n'));
