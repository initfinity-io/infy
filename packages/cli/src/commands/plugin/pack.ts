// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import { PackageError, packFiles, readPackage } from '@initfinity/plugin-sdk';
import { z } from 'zod/v4';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { folderFiles } from './shared.js';
export const pluginPack = defineCommand({
  path: ['plugin', 'pack'],
  summary: 'Build a registry package (.ifp) from a plugin folder',
  description:
    'Packs manifest.json, index.js and the optional README.md and icon.png into <name>-<version>.ifp, a zip with stored entries that gives the same bytes every time. The registry signs the package after its own scan; you never sign it. Run `plugin check` first; pack only refuses what the registry would refuse outright.',
  examples: [
    { cmd: 'initfinity plugin pack plugins/my-plugin', why: 'Write my-plugin-<version>.ifp in the current folder' },
  ],
  input: z.object({
    dir: z.string().default('.').meta({ positional: true, description: 'Plugin folder (default: current directory)' }),
    out: z
      .string()
      .optional()
      .meta({ alias: 'o', description: 'Package file to write (default <name>-<version>.ifp in the current folder)' }),
  }),
  output: z.object({
    file: z.string(),
    bytes: z.number(),
    sha256: z.string(),
    name: z.string(),
    version: z.string(),
    capabilities: z.array(z.string()),
    network: z.array(z.string()),
  }),
  errors: ['NOT_FOUND', 'USAGE_INVALID_VALUE'],
  scopes: [],
  effect: 'write',
  idempotent: true,
  handler: async (input, ctx) => {
    const dir = path.resolve(ctx.cwd, input.dir);
    if (!(await ctx.fs.isDirectory(dir)))
      throw new CliError('NOT_FOUND', `${input.dir} is not a folder`, { pointer: input.dir });
    const files = await folderFiles(ctx.fs, dir);
    try {
      const bytes = packFiles(files);
      const info = await readPackage(bytes);
      const file = input.out ?? `${info.manifest.name}-${info.manifest.version}.ifp`;
      await ctx.fs.writeFile(path.resolve(ctx.cwd, file), bytes);
      return {
        file,
        bytes: bytes.length,
        sha256: info.sha256,
        name: info.manifest.name,
        version: info.manifest.version,
        capabilities: info.manifest.capabilities,
        network: info.manifest.network,
      };
    } catch (e) {
      if (e instanceof PackageError)
        throw new CliError('USAGE_INVALID_VALUE', e.message, {
          pointer: input.dir,
          hint: 'Run `plugin check` to see what to fix.',
        });
      throw e;
    }
  },
  render: (d) =>
    `Wrote ${d.file} (${d.bytes} bytes)\nsha256 ${d.sha256}\nasks for: ${d.capabilities.join(', ') || 'no capabilities'}${d.network.length ? `; network: ${d.network.join(', ')}` : ''}`,
});
