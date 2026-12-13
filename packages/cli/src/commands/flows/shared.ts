// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import type { Flow } from '@initfinity/flow-schema';
import { z } from 'zod/v4';
import { apiRequest, DEFAULT_API_URL } from '../../api.js';
import type { CommandContext } from '../../define.js';
import { CliError } from '../../errors.js';
import { openLinks } from '../../links.js';
import { isFlowV1Bytes, isFlowV1Text, loadFlowV1, oldFormatError } from '../../v1-flow.js';
export const apiUrlInput = z
  .string()
  .optional()
  .meta({ description: `API address (default ${DEFAULT_API_URL}, or INITFINITY_API_URL)` });

export const MAX_PAGES = 20;

export const FLOW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export const idempotencyInput = z.string().optional().meta({
  description:
    'Make a repeated call safe: the same key returns the first result instead of acting again (1 to 128 characters: letters, digits, . _ : -). A random key is used by default, which only protects the automatic retries of this one call; pass your own, such as the CI job id, to protect a re-run of the whole job',
});

/** The key to send: the one given, or a fresh random one. */
export function keyFor(given: string | undefined): string {
  if (given === undefined) return crypto.randomUUID();
  if (!KEY_PATTERN.test(given))
    throw new CliError(
      'USAGE_INVALID_VALUE',
      'The idempotency key must be 1 to 128 characters: letters, digits, and . _ : -',
      { pointer: '--idempotency-key' },
    );
  return given;
}

export const FDL_ONLY = 'Only .fdl files are linked to cloud flows';

export function assertFlowId(id: string): void {
  if (!FLOW_ID.test(id))
    throw new CliError('USAGE_INVALID_VALUE', `Not a flow id: ${id}`, {
      pointer: 'id',
      hint: 'Run `initfinity flows list` to see ids.',
    });
}

/** Reads the stored JSON of a cloud flow as flow/1, filling a missing id or name from the record. */
export function storedFlow(data: { id: string; name: string; definition: string }): Flow {
  try {
    const value = JSON.parse(data.definition) as unknown;
    if (
      typeof value !== 'object' ||
      value === null ||
      (value as Flow).format !== 'initfinity.flow/1' ||
      !Array.isArray((value as Flow).nodes) ||
      !Array.isArray((value as Flow).edges)
    )
      throw new Error('not an initfinity.flow/1 flow');
    return { ...(value as Flow), id: (value as Flow).id || data.id, name: (value as Flow).name || data.name };
  } catch (err) {
    throw new CliError('FDL_PARSE', 'The stored flow could not be read as initfinity.flow/1', {
      cause: err,
      hint: 'Open it in the web app (it converts an old flow on open) and save it again, then retry.',
    });
  }
}

/** Loads a local flow/1 file and fails with the first error, so callers only ever see a valid Flow. */
export async function loadValid(
  ctx: CommandContext,
  file: string,
  display: string,
): Promise<{ flow: Flow; format: string }> {
  if (!(await ctx.fs.exists(file))) throw new CliError('NOT_FOUND', `No such file: ${display}`, { pointer: display });
  const ok =
    path.extname(file).toLowerCase() === '.flob'
      ? isFlowV1Bytes(await ctx.fs.readFile(file))
      : isFlowV1Text(await ctx.fs.readText(file));
  if (!ok) throw oldFormatError(display);
  try {
    const { flow } = await loadFlowV1(ctx, file);
    return { flow: flow as unknown as Flow, format: path.extname(file).slice(1) };
  } catch (err) {
    if (err instanceof CliError && err.code === 'USAGE_INVALID_VALUE')
      throw new CliError('FDL_PARSE', err.message, { pointer: display, ...(err.hint ? { hint: err.hint } : {}) });
    throw err;
  }
}

/** One flow with its definition. The route can answer 304 only to a conditional request, which this never sends. */
export async function fetchFlow(ctx: CommandContext, apiUrl: string, token: string, id: string) {
  const { data } = await apiRequest(ctx, apiUrl, 'get', '/flows/{id}', { params: { path: { id } }, token });
  if (!data) throw new CliError('INTERNAL', 'The API answered without the flow');
  return data;
}

export const flowRef = z
  .string()
  .meta({ positional: true, description: 'A flow id, or a .fdl file that is linked to one' });

/** An id as given, or the id (and last known etag) a linked file points at. */
export async function resolveRef(
  ctx: CommandContext,
  apiUrl: string,
  ref: string,
): Promise<{ id: string; file?: string; etag?: string }> {
  if (FLOW_ID.test(ref)) return { id: ref };
  const links = await openLinks(ctx);
  const target = path.resolve(ctx.cwd, ref);
  const link = links.get(apiUrl, target);
  if (!link)
    throw new CliError('NOT_FOUND', `${ref} is not a flow id and is not linked to one`, {
      hint: 'Pass a flow id, or link the file with `initfinity flows link <file> <id>`.',
    });
  return { id: link.id, file: target, etag: link.etag };
}

export const sleepFor = (ctx: CommandContext, ms: number) =>
  ctx.sleep ? ctx.sleep(ms) : new Promise<void>((resolve) => setTimeout(resolve, ms));

export const liveOutput = z.object({ id: z.string(), name: z.string(), enabled: z.boolean(), etag: z.string() });

export const execution = z.object({
  id: z.string(),
  status: z.string(),
  error: z.string().nullable(),
  result: z.string().nullable().optional(),
  durationMs: z.number().nullable().optional(),
  draft: z.boolean().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
