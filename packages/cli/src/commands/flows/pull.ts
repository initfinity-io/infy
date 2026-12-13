// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import { writeFlowFdl } from '@initfinity/fdl';
import { z } from 'zod/v4';
import { resolveApiUrl, resolveCredential } from '../../api.js';
import { findConfig } from '../../config.js';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { openLinks } from '../../links.js';
import { apiUrlInput, assertFlowId, fetchFlow, storedFlow } from './shared.js';
/** File-name safe form of a flow name. The name is untrusted text, so only plain characters survive. */
export function slugify(name: string): string {
  const s = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return s || 'flow';
}

export const flowsPull = defineCommand({
  path: ['flows', 'pull'],
  summary: 'Download a cloud flow as an FDL file',
  description:
    'Fetches one flow and writes it as FDL, remembering which cloud flow the file is (in .initfinity/links.json, kept out of git). Pulling again updates the same file. A file that is not linked to this flow is not overwritten without --force. ',
  keywords: ['download', 'fetch', 'clone', 'checkout', 'sync', 'export', 'cloud', 'hosted'],
  examples: [
    {
      cmd: 'initfinity flows pull 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c',
      why: 'Write the flow into the flows directory',
    },
    {
      cmd: 'initfinity flows pull 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c --out flows/mine.fdl',
      why: 'Choose the file name',
    },
    {
      cmd: 'initfinity flows pull 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c --stdout',
      why: 'Print the FDL and write nothing',
    },
  ],
  input: z.object({
    id: z.string().meta({ positional: true, description: 'Flow id from `flows list`' }),
    out: z
      .string()
      .optional()
      .meta({ alias: 'o', description: 'File to write (default: a name taken from the flow, in the flows directory)' }),
    force: z.boolean().default(false).meta({ description: 'Overwrite a file that is not linked to this flow' }),
    stdout: z.boolean().default(false).meta({ description: 'Print the FDL instead of writing a file' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({
    id: z.string(),
    name: z.string(),
    etag: z.string(),
    file: z.string().optional(),
    text: z.string().optional(),
    dropped: z.array(z.string()),
  }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'CONFLICT', 'NETWORK', 'RATE_LIMITED', 'FDL_PARSE', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:read'],
  untrusted: ['name', 'text', 'file'],
  effect: 'write',
  idempotent: true,
  handler: async (input, ctx) => {
    assertFlowId(input.id);
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const data = await fetchFlow(ctx, apiUrl, cred.token, input.id);

    const flow = storedFlow(data);
    let written: ReturnType<typeof writeFlowFdl>;
    try {
      written = writeFlowFdl(flow);
    } catch (err) {
      throw new CliError('FDL_PARSE', 'The stored flow could not be converted to FDL', {
        cause: err,
        hint: 'Open it in the web app and save it again, then retry.',
      });
    }
    for (const d of written.diagnostics) ctx.log(`warning ${d.code}: ${d.message}`);
    const dropped: string[] = [];

    if (input.stdout) return { id: data.id, name: data.name, etag: data.etag, text: written.text, dropped };

    const found = await findConfig(ctx.fs, ctx.cwd);
    const dir = input.out ? ctx.cwd : found.config.flows ? path.resolve(found.dir, found.config.flows) : ctx.cwd;
    const target = path.resolve(dir, input.out ?? `${slugify(data.name)}.fdl`);
    if (path.extname(target).toLowerCase() !== '.fdl') {
      throw new CliError('USAGE_INVALID_VALUE', '--out must end in .fdl', { pointer: '--out' });
    }
    const links = await openLinks(ctx);
    const existing = links.get(apiUrl, target);
    if ((await ctx.fs.exists(target)) && existing?.id !== data.id && !input.force) {
      throw new CliError('CONFLICT', `${links.rel(target)} already exists and is not linked to this flow`, {
        hint: 'Choose another name with --out, or pass --force to overwrite it.',
        pointer: links.rel(target),
      });
    }
    await ctx.fs.writeFile(target, written.text);
    links.set(apiUrl, target, { id: data.id, etag: data.etag });
    await links.save();
    return { id: data.id, name: data.name, etag: data.etag, file: links.rel(target), dropped };
  },
  render: (d) => (d.text !== undefined ? d.text.replace(/\n$/, '') : `Wrote ${d.file} from "${d.name}"`),
});
