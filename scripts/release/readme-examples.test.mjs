// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Runs every ```js example in a package README, so an example cannot stop working unnoticed. Each package is
// linked into a scratch node_modules the way an install would lay it out, and the example runs as a plain module.
// Needs the packages built (CI builds before it tests); without a build the test says so and skips.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const packages = fileURLToPath(new URL('../../packages', import.meta.url));
const built = existsSync(path.join(packages, 'fdl', 'dist', 'index.js'));

/** The ```js blocks of a README; ```ts blocks are illustrations and are not run. */
export const jsBlocks = (markdown) => [...markdown.matchAll(/^```js\n([\s\S]*?)^```$/gm)].map((m) => m[1]);

test('jsBlocks reads js fences only', () => {
  assert.deepEqual(jsBlocks('```js\nrun();\n```\n\n```ts\nskip();\n```\n```sh\nnpm i\n```\n'), ['run();\n']);
});

test('every js example in a package README runs', {
  skip: built ? false : 'build the packages first (pnpm build)',
}, (t) => {
  const scratch = mkdtempSync(path.join(tmpdir(), 'readme-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  mkdirSync(path.join(scratch, 'node_modules', '@initfinity'), { recursive: true });
  for (const dir of readdirSync(packages)) {
    const { name, private: isPrivate } = JSON.parse(readFileSync(path.join(packages, dir, 'package.json'), 'utf8'));
    if (!isPrivate)
      symlinkSync(path.join(packages, dir), path.join(scratch, 'node_modules', ...name.split('/')), 'junction');
  }
  let ran = 0;
  for (const dir of readdirSync(packages)) {
    const readme = path.join(packages, dir, 'README.md');
    if (!existsSync(readme)) continue;
    for (const [i, code] of jsBlocks(readFileSync(readme, 'utf8')).entries()) {
      const file = path.join(scratch, `${dir}-${i}.mjs`);
      writeFileSync(file, code);
      assert.doesNotThrow(
        () => execFileSync(process.execPath, [file], { cwd: scratch, stdio: 'pipe' }),
        `${dir}/README.md example ${i + 1}`,
      );
      ran++;
    }
  }
  assert.ok(ran >= 8, `ran ${ran} examples`);
});
