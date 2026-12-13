// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import type { Flow } from '@initfinity/flow-schema';
import { z } from 'zod/v4';
import { apiRequest, resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { diffFlows, renderDiff, stable } from '../../flowdiff.js';
import { openLinks } from '../../links.js';
import { apiUrlInput, FDL_ONLY, fetchFlow, idempotencyInput, keyFor, loadValid, storedFlow } from './shared.js';
export const flowsPush = defineCommand({
  path: ['flows', 'push'],
  summary: 'Upload a flow file to the cloud',
  description:
    'A linked file updates its cloud flow; an unlinked file creates a new flow and links it (that creation is retried safely after a network failure, and --idempotency-key makes a re-run of a CI job create it only once). The update is refused when the cloud copy changed since your last pull or push (exit 6): run `flows diff`, merge, and push again, or pass --force to overwrite. Properties FDL cannot carry (viewport, background) are kept from the cloud copy. A flow that is live needs the flows:deploy scope to change; new flows start switched off.',
  keywords: ['upload', 'save', 'sync', 'publish', 'update', 'cloud', 'hosted', 'send'],
  examples: [
    {
      cmd: 'initfinity flows push flows/hello.fdl --dry-run',
      why: 'See whether it would create or update, without sending anything',
    },
    { cmd: 'initfinity flows push flows/hello.fdl', why: 'Upload the file' },
  ],
  input: z.object({
    file: z.string().meta({ positional: true, description: 'Flow file (.fdl)' }),
    force: z
      .boolean()
      .default(false)
      .meta({ description: 'Overwrite even if the cloud copy changed since you last pulled' }),
    'dry-run': z.boolean().default(false).meta({ description: 'Report what would happen and send nothing' }),
    'idempotency-key': idempotencyInput,
    'api-url': apiUrlInput,
  }),
  output: z.object({
    action: z.enum(['created', 'updated', 'unchanged']),
    dryRun: z.boolean(),
    /** True when the cloud answered from an earlier call with the same idempotency key. */
    replayed: z.boolean().optional(),
    id: z.string().optional(),
    name: z.string(),
    etag: z.string().optional(),
    file: z.string(),
  }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'CONFLICT', 'NETWORK', 'RATE_LIMITED', 'FDL_PARSE', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:write'],
  untrusted: ['name', 'file'],
  effect: 'write',
  idempotent: false,
  handler: async (input, ctx) => {
    const target = path.resolve(ctx.cwd, input.file);
    if (path.extname(target).toLowerCase() !== '.fdl')
      throw new CliError('USAGE_INVALID_VALUE', FDL_ONLY, {
        pointer: input.file,
        hint: 'Convert it first: `initfinity convert <file> --to fdl`.',
      });
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const links = await openLinks(ctx);
    const file = links.rel(target);
    const link = links.get(apiUrl, target);
    const { flow: local } = await loadValid(ctx, target, input.file);

    if (!link) {
      if (input['dry-run']) return { action: 'created' as const, dryRun: true, name: local.name, file };
      const { data, headers } = await apiRequest(ctx, apiUrl, 'post', '/flows', {
        body: { name: local.name, definition: JSON.stringify(local) },
        token: cred.token,
        idempotencyKey: keyFor(input['idempotency-key']),
      });
      links.set(apiUrl, target, { id: data.id, etag: data.etag });
      await links.save();
      return {
        action: 'created' as const,
        dryRun: false,
        replayed: headers.get('idempotent-replayed') === 'true',
        id: data.id,
        name: data.name,
        etag: data.etag,
        file,
      };
    }

    const remote = await fetchFlow(ctx, apiUrl, cred.token, link.id);
    if (remote.etag !== link.etag && !input.force) {
      throw new CliError('CONFLICT', `The cloud copy of ${file} changed since you last pulled or pushed it`, {
        hint: `Run \`initfinity flows diff ${file}\` to see how, merge the changes, and push again; or pass --force to overwrite the cloud copy.`,
        pointer: file,
      });
    }

    // The file carries the whole flow, layout included, so what is uploaded is the file.
    const base = storedFlow(remote);
    const merged: Flow = local;

    if (stable(merged) === stable(base) && merged.name === remote.name) {
      if (!input['dry-run'] && link.etag !== remote.etag) {
        links.set(apiUrl, target, { id: link.id, etag: remote.etag });
        await links.save();
      }
      return {
        action: 'unchanged' as const,
        dryRun: input['dry-run'],
        id: link.id,
        name: remote.name,
        etag: remote.etag,
        file,
      };
    }
    if (input['dry-run'])
      return { action: 'updated' as const, dryRun: true, id: link.id, name: merged.name, etag: remote.etag, file };

    if (remote.enabled) ctx.guardLive?.(`push to the live flow "${remote.name}"`);
    const { data } = await apiRequest(ctx, apiUrl, 'put', '/flows/{id}', {
      params: { path: { id: link.id }, header: { 'If-Match': remote.etag } },
      body: { name: merged.name, definition: JSON.stringify(merged) },
      token: cred.token,
    });
    links.set(apiUrl, target, { id: data.id, etag: data.etag });
    await links.save();
    return { action: 'updated' as const, dryRun: false, id: data.id, name: data.name, etag: data.etag, file };
  },
  render: (d) => {
    const verb = d.dryRun
      ? { created: 'Would create', updated: 'Would update', unchanged: 'No changes to push for' }[d.action]
      : { created: 'Created', updated: 'Updated', unchanged: 'No changes to push for' }[d.action];
    return `${verb} "${d.name}" from ${d.file}${d.id ? ` (${d.id})` : ''}`;
  },
});

export const flowsDiff = defineCommand({
  path: ['flows', 'diff'],
  summary: 'Compare a linked file with its cloud flow',
  description:
    'Shows what a push would change, and whether the cloud copy has changed since your last pull or push. Compares nodes, fields and edges by id; moving nodes is not a difference.',
  keywords: ['compare', 'difference', 'changed', 'cloud', 'remote', 'conflict', 'status'],
  examples: [{ cmd: 'initfinity flows diff flows/hello.fdl', why: 'See how the file differs from the cloud copy' }],
  input: z.object({
    file: z.string().meta({ positional: true, description: 'A linked .fdl file' }),
    format: z.enum(['text', 'markdown']).default('text').meta({ description: 'How the differences are written' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({
    id: z.string(),
    identical: z.boolean(),
    remoteChanged: z.boolean(),
    text: z.string(),
  }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED', 'FDL_PARSE', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:read'],
  untrusted: ['text'],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const target = path.resolve(ctx.cwd, input.file);
    if (path.extname(target).toLowerCase() !== '.fdl')
      throw new CliError('USAGE_INVALID_VALUE', FDL_ONLY, { pointer: input.file });
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const links = await openLinks(ctx);
    const link = links.get(apiUrl, target);
    if (!link)
      throw new CliError('NOT_FOUND', `${links.rel(target)} is not linked to a cloud flow`, {
        hint: 'Link it with `initfinity flows link <file> <id>`, or create the flow with `initfinity flows push`.',
      });
    const { flow: local } = await loadValid(ctx, target, input.file);
    const remote = await fetchFlow(ctx, apiUrl, cred.token, link.id);
    // Cloud on the left, file on the right: "added" means a push would add it.
    const d = diffFlows(storedFlow(remote), local, { layout: false });
    return {
      id: link.id,
      identical: d.identical,
      remoteChanged: remote.etag !== link.etag,
      text: renderDiff(d, input.format),
    };
  },
  render: (d) => `${d.remoteChanged ? 'The cloud copy has changed since your last pull or push.\n' : ''}${d.text}`,
});
