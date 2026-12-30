// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// The checks and labels the pull request workflow applies. The pure functions are tested in pr-checks.test.mjs.
// The workflow runs this file from the base branch, never from the pull request, because it has write access.
//
//   node scripts/ci/pr-checks.mjs <label|title|changeset|welcome>
//
// Reads GH_REPO and PR_NUMBER from the environment and talks to GitHub through the `gh` CLI.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TITLE_TYPES = ['feat', 'fix', 'docs', 'chore', 'refactor', 'test', 'perf', 'build', 'ci', 'revert'];

// Conventional commit title: `type: subject` or `type(scope): subject`, with `!` after the type for a breaking change.
const TITLE = new RegExp(`^(${TITLE_TYPES.join('|')})(\\([a-z0-9._/-]+\\))?!?: \\S.*$`);

/** Returns a problem description, or null when the title is acceptable. */
export function titleProblem(title) {
  if (!TITLE.test(title)) {
    return `The title "${title}" does not look like \`type: subject\`. Use one of: ${TITLE_TYPES.join(', ')}. Example: \`fix(cli): report the missing file\`.`;
  }
  if (title.length > 100)
    return 'The title is longer than 100 characters. Keep it short; put detail in the description.';
  return null;
}

/** Labels like `pkg: cli` for each package a pull request touches. */
export function packageLabels(files) {
  const names = new Set();
  for (const file of files) {
    const match = /^packages\/([^/]+)\//.exec(file);
    if (match) names.add(`pkg: ${match[1]}`);
  }
  return [...names].sort();
}

/** The `size/*` label for the number of changed lines. */
export function sizeLabel(changedLines) {
  if (changedLines < 10) return 'size/XS';
  if (changedLines < 50) return 'size/S';
  if (changedLines < 250) return 'size/M';
  if (changedLines < 1000) return 'size/L';
  return 'size/XL';
}

export const SIZE_LABELS = ['size/XS', 'size/S', 'size/M', 'size/L', 'size/XL'];

const isTest = (file) => /(^|\/)(test|tests|__tests__)\//.test(file) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);

/** True when the change touches published source that users could notice. */
export function needsChangeset(files) {
  return files.some(
    (file) => /^packages\/[^/]+\/(src|bin)\//.test(file) && !isTest(file) && !file.startsWith('packages/vscode/test/'),
  );
}

/** True when the pull request adds a changeset (the README in the folder does not count). */
export function hasChangeset(files) {
  return files.some((file) => /^\.changeset\/(?!README\.md$)[^/]+\.md$/.test(file));
}

/**
 * True when the pull request already ran `pnpm version-packages`, which turns its changesets into changelog entries: a
 * package gets a new version, and its changelog a section for that version that describes a change. Sections that only
 * say "No changes" or list updated dependencies do not count. Takes the files as the GitHub API returns them.
 */
export function hasVersionBump(entries) {
  const patches = new Map(entries.map((entry) => [entry.filename, entry.patch ?? '']));
  return [...patches].some(([file, patch]) => {
    const dir = /^(packages\/[^/]+)\/package\.json$/.exec(file)?.[1];
    const version = /^\+ {2}"version": "([^"]+)"/m.exec(patch)?.[1];
    if (!dir || !version) return false;
    const added = (patches.get(`${dir}/CHANGELOG.md`) ?? '')
      .split('\n')
      .filter((line) => line.startsWith('+'))
      .map((line) => line.slice(1));
    const start = added.indexOf(`## ${version}`);
    return start !== -1 && added.slice(start).some((line) => /^- (?!Updated dependencies|@initfinity\/)\S/.test(line));
  });
}

export const LABEL_COLORS = { pkg: 'c5def5', size: 'ededed' };

function gh(args, input) {
  return execFileSync('gh', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] });
}

function pull(repo, number) {
  return JSON.parse(gh(['api', `repos/${repo}/pulls/${number}`]));
}

function changedEntries(repo, number) {
  const pages = JSON.parse(gh(['api', '--paginate', '--slurp', `repos/${repo}/pulls/${number}/files?per_page=100`]));
  return pages.flat();
}

const changedFiles = (repo, number) => changedEntries(repo, number).map((entry) => entry.filename);

/**
 * The description of a `pkg: <name>` or `size/*` label. The maintainers' settings script sets the same text, so a label
 * this workflow creates matches the one it would create, and a check for drift stays quiet.
 */
export function labelDescription(name) {
  if (name.startsWith('size/')) return 'Lines changed in the pull request';
  const pkg = name.replace(/^pkg: /, '');
  if (pkg === 'cli') return 'The infy command line';
  if (pkg === 'vscode') return 'VS Code extension';
  return `Package @initfinity/${pkg}`;
}

function ensureLabel(repo, name) {
  const color = LABEL_COLORS[name.startsWith('size/') ? 'size' : 'pkg'];
  gh(['label', 'create', name, '--repo', repo, '--color', color, '--description', labelDescription(name), '--force']);
}

function runLabel(repo, number) {
  const pr = pull(repo, number);
  const want = [...packageLabels(changedFiles(repo, number)), sizeLabel(pr.additions + pr.deletions)];
  const have = pr.labels.map((label) => label.name);
  const stale = have.filter((name) => (name.startsWith('size/') || name.startsWith('pkg: ')) && !want.includes(name));
  for (const name of want) {
    if (!have.includes(name)) {
      ensureLabel(repo, name);
      gh(['pr', 'edit', String(number), '--repo', repo, '--add-label', name]);
    }
  }
  for (const name of stale) gh(['pr', 'edit', String(number), '--repo', repo, '--remove-label', name]);
  console.log(`labels: ${want.join(', ') || 'none'}`);
}

function runTitle(repo, number) {
  const problem = titleProblem(pull(repo, number).title);
  if (problem) {
    console.log(`::error title=Pull request title::${problem}`);
    process.exit(1);
  }
  console.log('The title is fine.');
}

function runChangeset(repo, number) {
  const pr = pull(repo, number);
  const have = pr.labels.map((label) => label.name);
  if (have.includes('no-changeset') || pr.user.type === 'Bot') {
    console.log('Skipped: no changeset needed for this pull request.');
    return;
  }
  const entries = changedEntries(repo, number);
  const files = entries.map((entry) => entry.filename);
  if (needsChangeset(files) && !hasChangeset(files) && !hasVersionBump(entries)) {
    console.log(
      '::error title=Changeset::This change touches package source but adds no changeset. Run `pnpm changeset` and commit the file. If users will not notice the change, ask a maintainer to add the `no-changeset` label.',
    );
    process.exit(1);
  }
  console.log('The changeset requirement is met.');
}

const WELCOME = `Thanks for your first pull request, and welcome. A few things to expect:

- A bot will ask you to sign the [CLA](https://github.com/initfinity-io/infy/blob/main/CLA.md) once. Reply with the sentence it gives you and the check turns green.
- CI runs on Linux, macOS, and Windows. If something fails and the reason is not clear, ask here.
- A maintainer will review it, usually within five business days. See [GOVERNANCE.md](https://github.com/initfinity-io/infy/blob/main/GOVERNANCE.md).

<!-- first-pr-welcome -->`;

function runWelcome(repo, number) {
  const pr = pull(repo, number);
  if (!['FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER'].includes(pr.author_association)) {
    console.log('Not a first pull request; no welcome.');
    return;
  }
  const comments = JSON.parse(
    gh(['api', '--paginate', '--slurp', `repos/${repo}/issues/${number}/comments?per_page=100`]),
  ).flat();
  if (comments.some((comment) => comment.body?.includes('<!-- first-pr-welcome -->'))) return;
  gh(['api', `repos/${repo}/issues/${number}/comments`, '-f', `body=${WELCOME}`]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = process.env.GH_REPO;
  const number = Number(process.env.PR_NUMBER);
  const commands = { label: runLabel, title: runTitle, changeset: runChangeset, welcome: runWelcome };
  const run = commands[process.argv[2]];
  if (!run || !repo || !number) {
    console.error(
      'usage: GH_REPO=owner/name PR_NUMBER=n node scripts/ci/pr-checks.mjs <label|title|changeset|welcome>',
    );
    process.exit(2);
  }
  run(repo, number);
}
