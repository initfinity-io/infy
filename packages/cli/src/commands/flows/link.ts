// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import { z } from 'zod/v4';
import { resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { diffFlows } from '../../flowdiff.js';
import { openLinks } from '../../links.js';
import { apiUrlInput, assertFlowId, FDL_ONLY, fetchFlow, loadValid, storedFlow } from './shared.js';
export const flowsLink = defineCommand({
  path: ['flows', 'link'],
  summary: 'Tie a local file to an existing cloud flow',
  description:
    'Records that a .fdl file is a cloud flow, so `flows push` updates it instead of creating a new one. If the file already matches the cloud copy the link starts in step; otherwise it starts out of step, and the first push needs --force (or pull the cloud copy over the file first).',
  keywords: ['connect', 'associate', 'attach', 'cloud', 'hosted'],
  examples: [
    {
      cmd: 'initfinity flows link flows/hello.fdl 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c',
      why: 'Make this file the cloud flow',
    },
  ],
  input: z.object({
    file: z.string().meta({ positional: true, description: 'Local .fdl file' }),
    id: z.string().meta({ positional: true, description: 'Flow id from `flows list`' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({ file: z.string(), id: z.string(), inStep: z.boolean() }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED', 'FDL_PARSE', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:read'],
  untrusted: ['file'],
  effect: 'write',
  idempotent: true,
  handler: async (input, ctx) => {
    assertFlowId(input.id);
    const target = path.resolve(ctx.cwd, input.file);
    if (path.extname(target).toLowerCase() !== '.fdl')
      throw new CliError('USAGE_INVALID_VALUE', FDL_ONLY, { pointer: input.file });
    if (!(await ctx.fs.exists(target)))
      throw new CliError('NOT_FOUND', `No such file: ${input.file}`, { pointer: input.file });
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { flow: local } = await loadValid(ctx, target, input.file);
    const remote = await fetchFlow(ctx, apiUrl, cred.token, input.id);
    const inStep = diffFlows(storedFlow(remote), local, { layout: false }).identical;
    const links = await openLinks(ctx);
    // An empty etag matches nothing, so the first push stops until the person has looked.
    links.set(apiUrl, target, { id: input.id, etag: inStep ? remote.etag : '' });
    await links.save();
    return { file: links.rel(target), id: input.id, inStep };
  },
  render: (d) =>
    `Linked ${d.file} to ${d.id}${d.inStep ? '' : ' (the file differs from the cloud copy; run `initfinity flows diff` before pushing)'}`,
});

export const flowsUnlink = defineCommand({
  path: ['flows', 'unlink'],
  summary: 'Forget which cloud flow a file belongs to',
  description:
    'Removes the link only. The file and the cloud flow are not changed; the next push of the file creates a new flow.',
  keywords: ['disconnect', 'detach', 'remove', 'cloud'],
  examples: [{ cmd: 'initfinity flows unlink flows/hello.fdl', why: 'Stop treating the file as a cloud flow' }],
  input: z.object({
    file: z.string().meta({ positional: true, description: 'Local .fdl file' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({ file: z.string(), id: z.string() }),
  errors: ['NOT_FOUND'],
  scopes: [],
  untrusted: ['file'],
  effect: 'write',
  idempotent: false,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const links = await openLinks(ctx);
    const target = path.resolve(ctx.cwd, input.file);
    const link = links.get(apiUrl, target);
    if (!link) throw new CliError('NOT_FOUND', `${links.rel(target)} is not linked`, { pointer: input.file });
    links.remove(apiUrl, target);
    await links.save();
    return { file: links.rel(target), id: link.id };
  },
  render: (d) => `Unlinked ${d.file} from ${d.id}`,
});

// ── enable, run and usage ────────────────────────────────────────────────────
