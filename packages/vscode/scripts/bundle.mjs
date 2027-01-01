// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Bundles the extension and its language client into one file, so the packaged extension needs no node_modules.
import { build } from 'esbuild';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });

// minimatch's entry point is a prebuilt file with its dependencies inlined, which would leave them out of the notices.
const client = createRequire(createRequire(import.meta.url).resolve('vscode-languageclient/node'));
const minimatch = path.join(path.dirname(client.resolve('minimatch')), 'index.js');

const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.js',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  external: ['vscode'],
  alias: { minimatch },
  minify: true,
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
});

// Minification drops license comments: record what went in, for the notices step of the build script.
mkdirSync(`${root}node_modules/.cache`, { recursive: true });
writeFileSync(`${root}node_modules/.cache/bundle-meta.json`, JSON.stringify(metafile));
