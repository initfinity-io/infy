// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// The extension's listing is made from its manifest, and a published version cannot be changed. Check the parts a
// registry would otherwise reject or show broken.
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../../packages/vscode/', import.meta.url));
const manifest = JSON.parse(readFileSync(`${dir}package.json`, 'utf8'));

test('the version is plain x.y.z, as the Marketplace requires', () => {
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test('the listing has an icon, a banner, and the links', () => {
  assert.strictEqual(manifest.publisher, 'initfinity');
  assert.ok(existsSync(`${dir}${manifest.icon}`), 'icon file exists');
  const png = readFileSync(`${dir}${manifest.icon}`);
  assert.strictEqual(png.readUInt32BE(16), 128, 'icon is 128 pixels wide');
  assert.strictEqual(png.readUInt32BE(20), 128, 'icon is 128 pixels tall');
  assert.ok(manifest.galleryBanner?.color);
  for (const k of ['repository', 'bugs', 'homepage', 'license', 'keywords', 'categories']) assert.ok(manifest[k], k);
});

test('everything the listing shows ships in the package', () => {
  for (const f of [manifest.icon, 'README.md', 'CHANGELOG.md', 'LICENSE']) assert.ok(manifest.files.includes(f), f);
});

test('the description is the approved one', () => {
  assert.strictEqual(
    manifest.description,
    'Language support for Initfinity flows (.fdl): syntax highlighting, diagnostics, completion, hover, formatting, quick fixes, and a graph view, powered by the Initfinity CLI.',
  );
});
