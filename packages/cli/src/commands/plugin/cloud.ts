// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import { PackageError, packFiles, readPackage } from '@initfinity/plugin-sdk';
import { z } from 'zod/v4';
import { apiRequest, DEFAULT_API_URL, resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { folderFiles } from './shared.js';

const apiUrlInput = z
  .string()
  .optional()
  .meta({ description: `API address (default ${DEFAULT_API_URL}, or INITFINITY_API_URL)` });

const scanOut = z.object({ blocked: z.array(z.string()), review: z.array(z.string()), notes: z.array(z.string()) });

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

export const pluginTerms = defineCommand({
  path: ['plugin', 'terms'],
  summary: 'Show the plugin developer terms',
  description:
    'Prints the plugin developer terms and their version. Publishing needs the version accepted: pass it to `plugin publish --accept-terms`.',
  examples: [{ cmd: 'initfinity plugin terms', why: 'Read the terms before your first publish' }],
  input: z.object({ 'api-url': apiUrlInput }),
  output: z.object({ version: z.string(), text: z.string() }),
  errors: ['AUTH_REQUIRED', 'NETWORK', 'RATE_LIMITED'],
  scopes: ['plugins:publish'],
  untrusted: [],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { data } = await apiRequest(ctx, apiUrl, 'get', '/plugins/terms', { token: cred.token });
    return data;
  },
  render: (d) => `Version ${d.version}\n\n${d.text}`,
});

export const pluginPublish = defineCommand({
  path: ['plugin', 'publish'],
  summary: 'Upload a plugin to the catalog',
  description:
    'Packs a plugin folder (or takes a .ifp file from `plugin pack`) and uploads it. The catalog scans every version. A clean update of a plugin that was already reviewed is signed at once; a new plugin, or one asking for filesystem, assistant, credential, clipboard or network access, waits for a person to review it. A version the scan blocks is refused with the reasons. You must accept the developer terms once (`plugin terms`). At most 10 uploads an hour.',
  keywords: ['catalog', 'registry', 'upload', 'submit', 'release', 'cloud'],
  examples: [
    {
      cmd: 'initfinity plugin publish plugins/my-plugin --accept-terms v-test',
      why: 'Pack and upload; prints whether it is approved or waiting for review',
    },
    {
      cmd: 'initfinity plugin publish plugins/my-plugin --accept-terms v-test',
      why: 'Accept the terms version you read, then upload',
    },
  ],
  input: z.object({
    source: z
      .string()
      .default('.')
      .meta({ positional: true, description: 'Plugin folder or a .ifp file (default: current directory)' }),
    'accept-terms': z.string().optional().meta({ description: 'The terms version you have read (see `plugin terms`)' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({ name: z.string(), version: z.string(), status: z.enum(['pending', 'approved']), scan: scanOut }),
  errors: [
    'AUTH_REQUIRED',
    'NOT_FOUND',
    'USAGE_INVALID_VALUE',
    'PUBLISH_BLOCKED',
    'CONFLICT',
    'NETWORK',
    'RATE_LIMITED',
  ],
  scopes: ['plugins:publish'],
  untrusted: [],
  effect: 'write',
  idempotent: false,
  handler: async (input, ctx) => {
    const target = path.resolve(ctx.cwd, input.source);
    let bytes: Uint8Array;
    if (target.endsWith('.ifp')) {
      if (!(await ctx.fs.exists(target)))
        throw new CliError('NOT_FOUND', `${input.source} does not exist`, { pointer: input.source });
      bytes = await ctx.fs.readFile(target);
    } else {
      if (!(await ctx.fs.isDirectory(target)))
        throw new CliError('NOT_FOUND', `${input.source} is not a folder or a .ifp file`, { pointer: input.source });
      const files = await folderFiles(ctx.fs, target);
      try {
        bytes = packFiles(files);
      } catch (e) {
        if (e instanceof PackageError)
          throw new CliError('USAGE_INVALID_VALUE', e.message, {
            pointer: input.source,
            hint: 'Run `plugin check` to see what to fix.',
          });
        throw e;
      }
    }
    let name: string;
    try {
      name = (await readPackage(bytes)).manifest.name;
    } catch (e) {
      if (e instanceof PackageError) throw new CliError('USAGE_INVALID_VALUE', e.message, { pointer: input.source });
      throw e;
    }
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { data } = await apiRequest(ctx, apiUrl, 'post', '/plugins/{name}/versions', {
      params: { path: { name } },
      body: {
        package: b64(bytes),
        ...(input['accept-terms'] !== undefined ? { acceptTerms: input['accept-terms'] } : {}),
      },
      token: cred.token,
    });
    return data;
  },
  render: (d) =>
    `${d.name} ${d.version}: ${d.status === 'approved' ? 'approved and signed; it is in the catalog' : 'uploaded; a person will review it before it is signed'}` +
    (d.scan.review.length ? `\nReview because: ${d.scan.review.join('; ')}` : '') +
    (d.scan.notes.length ? `\nNotes: ${d.scan.notes.join('; ')}` : ''),
});

export const pluginStatus = defineCommand({
  path: ['plugin', 'status'],
  summary: 'Show the review status of one of your plugin versions',
  description:
    "Shows whether a version you uploaded is waiting for review, approved or rejected, with the scan findings and the reviewer's note. Only the plugin's author can see this.",
  examples: [{ cmd: 'initfinity plugin status my-plugin 1.0.0', why: 'Check whether the review has finished' }],
  input: z.object({
    name: z.string().meta({ positional: true, description: 'Plugin name' }),
    version: z.string().meta({ positional: true, description: 'Version, for example 1.0.0' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({
    name: z.string(),
    version: z.string(),
    status: z.enum(['pending', 'approved', 'rejected']),
    scan: scanOut,
    reviewNote: z.string().nullable(),
    createdAt: z.string(),
  }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED'],
  scopes: ['plugins:publish'],
  untrusted: ['reviewNote'],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { data } = await apiRequest(ctx, apiUrl, 'get', '/plugins/{name}/versions/{version}', {
      params: { path: { name: input.name, version: input.version } },
      token: cred.token,
    });
    return { ...data, createdAt: String(data.createdAt) };
  },
  render: (d) =>
    `${d.name} ${d.version}: ${d.status}${d.reviewNote ? `\nReviewer: ${d.reviewNote}` : ''}${d.scan.blocked.length ? `\nBlocked: ${d.scan.blocked.join('; ')}` : ''}${d.scan.review.length ? `\nReview because: ${d.scan.review.join('; ')}` : ''}`,
});

export const pluginWithdraw = defineCommand({
  path: ['plugin', 'withdraw'],
  summary: 'Hide one of your plugins from the catalog',
  description:
    "Hides every version of the plugin: the catalog stops offering it and no updates ship. People who already installed it keep their working copies, and Initfinity keeps the stored packages. Publishing a new version makes the plugin visible again. Only the plugin's author can do this.",
  keywords: ['unpublish', 'hide', 'remove', 'catalog', 'registry', 'cloud'],
  examples: [{ cmd: 'initfinity plugin withdraw my-plugin', why: 'Take my-plugin out of the catalog' }],
  input: z.object({
    name: z.string().meta({ positional: true, description: 'Plugin name' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({ name: z.string(), hidden: z.number() }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED'],
  scopes: ['plugins:publish'],
  effect: 'write',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { data } = await apiRequest(ctx, apiUrl, 'post', '/plugins/{name}/withdraw', {
      params: { path: { name: input.name } },
      token: cred.token,
    });
    return data;
  },
  render: (d) =>
    `${d.name} is hidden from the catalog (${d.hidden} version${d.hidden === 1 ? '' : 's'}). Installed copies keep working.`,
});
