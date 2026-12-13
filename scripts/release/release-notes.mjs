#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Release notes from the per-package CHANGELOG.md files: for each package, the sections for versions released since
// the previous release tag, up to the version at this tag. GitHub's own generated notes (merged pull requests and
// new contributors) are added after these by the release workflow.
//   node scripts/release/release-notes.mjs v0.2.0 > notes.md
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/;

/** Orders two semver versions, a pre-release before its release. */
export function compare(a, b) {
  const x = SEMVER.exec(a);
  const y = SEMVER.exec(b);
  if (!x || !y) throw new Error(`Not a version: ${!x ? a : b}`);
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) < Number(y[i]) ? -1 : 1;
  if (x[4] === y[4]) return 0;
  if (x[4] === undefined) return 1;
  if (y[4] === undefined) return -1;
  return x[4] < y[4] ? -1 : 1;
}

/** The `## <version>` sections of a changelog: version and body. */
export function sections(changelog) {
  const out = [];
  let current;
  for (const line of changelog.split('\n')) {
    const m = /^## (\S+)\s*$/.exec(line);
    if (m) out.push((current = { version: m[1], lines: [] }));
    else if (current) current.lines.push(line);
  }
  return out.map((s) => ({ version: s.version, body: s.lines.join('\n').trim() }));
}

/**
 * A section body without the entries that only restate a version bump ("Updated dependencies" and its list) and
 * without headings left empty by that.
 */
export function clean(body) {
  const lines = body.split('\n');
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^- Updated dependencies/.test(lines[i] ?? '')) {
      while (i + 1 < lines.length && /^\s+- /.test(lines[i + 1] ?? '')) i++;
      continue;
    }
    kept.push(lines[i] ?? '');
  }
  const text = kept
    .join('\n')
    .replace(/^### .*\n+(?=### |(?![\s\S]))/gm, '')
    .trim();
  return /^No changes in this release\.?$/.test(text) ? '' : text;
}

/**
 * Markdown notes for a release. `packages` is a list of { name, changelog, since }: `since` is the package's version at
 * the previous release (undefined for the first release), and `version` the release being made.
 */
export function compose(packages, version) {
  const parts = [];
  for (const p of packages) {
    const wanted = sections(p.changelog)
      .filter((s) => (p.since === undefined || compare(s.version, p.since) > 0) && compare(s.version, p.current) <= 0)
      .map((s) => ({ version: s.version, body: clean(s.body) }))
      .filter((s) => s.body !== '');
    if (wanted.length === 0) continue;
    parts.push(
      `### ${p.name}\n\n${wanted.map((s) => `#### ${s.version}\n\n${s.body.replace(/^### /gm, '##### ')}`).join('\n\n')}`,
    );
  }
  if (parts.length === 0) return `No package changelog entries for ${version}.\n`;
  return `## Changes in ${version}\n\n${parts.join('\n\n')}\n`;
}

function git(root, ...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const tag = process.argv[2];
  if (!tag) throw new Error('usage: release-notes.mjs <tag>');
  let previous;
  try {
    previous = git(root, 'describe', '--tags', '--abbrev=0', '--match', 'v*', `${tag}^`);
  } catch {
    previous = undefined;
  }
  const packages = [];
  for (const dir of readdirSync(path.join(root, 'packages')).sort()) {
    const pkgFile = path.join(root, 'packages', dir, 'package.json');
    const log = path.join(root, 'packages', dir, 'CHANGELOG.md');
    if (!existsSync(pkgFile) || !existsSync(log)) continue;
    const manifest = JSON.parse(readFileSync(pkgFile, 'utf8'));
    let since;
    if (previous) {
      try {
        since = JSON.parse(git(root, 'show', `${previous}:packages/${dir}/package.json`)).version;
      } catch {
        since = undefined;
      }
    }
    packages.push({ name: manifest.name, current: manifest.version, since, changelog: readFileSync(log, 'utf8') });
  }
  process.stdout.write(compose(packages, tag.replace(/^v/, '')));
}
