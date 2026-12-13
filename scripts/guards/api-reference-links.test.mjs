// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Every library's homepage and README link into the generated reference must name a page the site really has. Needs
// `pnpm docs:api` to have run; skipped (with a note) when docs-site/ is missing.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const site = `${root}docs-site`;
const BASE = 'https://docs.initfinity.io/';

test('links from package metadata and READMEs resolve in the generated reference', {
  skip: !existsSync(site) && 'run pnpm docs:api first',
}, () => {
  for (const dir of readdirSync(`${root}packages`)) {
    const pkgFile = `${root}packages/${dir}/package.json`;
    if (!existsSync(pkgFile)) continue;
    const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
    const readme = existsSync(`${root}packages/${dir}/README.md`)
      ? readFileSync(`${root}packages/${dir}/README.md`, 'utf8')
      : '';
    const links = new Set([pkg.homepage ?? '', ...(readme.match(/https:\/\/docs\.initfinity\.io\/[^\s>)]*/g) ?? [])]);
    for (const link of links) {
      if (!link.startsWith(BASE)) continue;
      const file = link.slice(BASE.length).split('#')[0] || 'index.html';
      assert.ok(existsSync(`${site}/${file}`), `${pkg.name}: ${link} is not in the generated reference`);
    }
  }
});
