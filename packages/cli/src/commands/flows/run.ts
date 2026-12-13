// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import path from 'node:path';
import { z } from 'zod/v4';
import { apiRequest, resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { defined } from '../../invariant.js';
import {
  apiUrlInput,
  type execution,
  flowRef,
  idempotencyInput,
  keyFor,
  loadValid,
  resolveRef,
  sleepFor,
} from './shared.js';

const TERMINAL = new Set(['completed', 'failed', 'skipped']);

type Execution = z.infer<typeof execution>;

export const flowsRun = defineCommand({
  path: ['flows', 'run'],
  summary: 'Run a cloud flow, or a local file without saving it',
  description:
    'Starts one run of a flow that is live (see `flows enable`) and prints its execution id. With --file it runs a local .fdl file as it is on disk, without saving or enabling anything: nothing appears in `flows list`, no live-flow slot is used, and the run record is kept for 24 hours so you can read it with `flows runs` (at most 20 are kept at once). That is the way to try an edit to a flow that is already live. With --draft it also runs a flow that is switched off, so you can test an edit (`flows push`, then `flows run --draft`) without using one of your live-flow slots: the flow stays off and no schedules are created, but the run uses your real hosted credentials, makes real outbound calls and counts against your run allowance. With --wait it follows the run to the end and prints the result; a run that ends in an error exits 1 so scripts and CI stop. The run counts against your monthly run allowance. The payload is the trigger data the flow receives (a JSON object, up to 64 KB). Starting the run is retried safely after a network failure; pass --idempotency-key (for example the CI job id) so that re-running a whole job does not start a second run.',
  keywords: ['execute', 'trigger', 'invoke', 'start', 'fire', 'cloud', 'hosted', 'ci'],
  examples: [
    { cmd: 'initfinity flows run 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c', why: 'Start a run and return at once' },
    {
      cmd: 'initfinity flows run 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c --payload \'{"name":"Ada"}\' --wait',
      why: 'Send trigger data and wait for the result',
    },
    {
      cmd: 'initfinity flows run 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c --draft',
      why: 'Try a flow that is switched off, without enabling it',
    },
    {
      cmd: 'initfinity flows run --file flows/hello.fdl --wait',
      why: 'Try the file on disk without saving it to the cloud',
    },
  ],
  input: z.object({
    flow: flowRef.optional(),
    file: z.string().optional().meta({
      description: 'Run this local .fdl file without saving it (a draft run; nothing is created in your flow list)',
    }),
    payload: z.string().optional().meta({ description: 'Trigger data as a JSON object' }),
    'payload-file': z.string().optional().meta({ description: 'Read the trigger data from a JSON file instead' }),
    target: z.string().optional().meta({ description: 'Start from this node (id or label) instead of the default' }),
    draft: z.boolean().default(false).meta({ description: 'Run a flow that is switched off, without enabling it' }),
    wait: z.boolean().default(false).meta({ description: 'Wait for the run to finish and print its result' }),
    timeout: z.coerce
      .number()
      .int()
      .min(1)
      .max(900)
      .default(120)
      .meta({ description: 'Seconds to wait with --wait (1 to 900)' }),
    'idempotency-key': idempotencyInput,
    'api-url': apiUrlInput,
  }),
  output: z.object({
    id: z.string(),
    inline: z.boolean().optional(),
    expiresAt: z.string().optional(),
    replayed: z.boolean().optional(),
    executionId: z.string(),
    status: z.string(),
    result: z.string().nullable().optional(),
    error: z.string().nullable().optional(),
    durationMs: z.number().nullable().optional(),
  }),
  errors: [
    'AUTH_REQUIRED',
    'NOT_FOUND',
    'CONFLICT',
    'FLOW_NOT_LIVE',
    'FDL_PARSE',
    'RUN_FAILED',
    'RUN_TIMEOUT',
    'NETWORK',
    'RATE_LIMITED',
    'USAGE_INVALID_VALUE',
  ],
  scopes: ['flows:run', 'executions:read'],
  untrusted: ['result', 'error'],
  effect: 'write',
  idempotent: false,
  handler: async (input, ctx) => {
    if (input.payload !== undefined && input['payload-file'] !== undefined) {
      throw new CliError('USAGE_INVALID_VALUE', 'Use --payload or --payload-file, not both', { pointer: '--payload' });
    }
    let raw = input.payload;
    if (input['payload-file'] !== undefined) {
      const file = path.resolve(ctx.cwd, input['payload-file']);
      if (!(await ctx.fs.exists(file)))
        throw new CliError('NOT_FOUND', `No such file: ${input['payload-file']}`, { pointer: '--payload-file' });
      raw = await ctx.fs.readText(file);
    }
    let payload: Record<string, unknown> | undefined;
    if (raw !== undefined) {
      try {
        const value = JSON.parse(raw) as unknown;
        if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('not an object');
        payload = value as Record<string, unknown>;
      } catch {
        throw new CliError('USAGE_INVALID_VALUE', 'The payload must be a JSON object', {
          pointer: input.payload !== undefined ? '--payload' : '--payload-file',
        });
      }
    }

    if ((input.flow === undefined) === (input.file === undefined)) {
      throw new CliError(
        'USAGE_INVALID_VALUE',
        input.flow === undefined
          ? 'Name a flow to run, or pass --file with a local .fdl file'
          : 'Use a flow or --file, not both',
        { pointer: input.flow === undefined ? 'flow' : '--file' },
      );
    }
    // Read and check the file before any sign-in or network use, so a mistake in it costs nothing.
    let inline: { name: string; definition: string } | undefined;
    if (input.file !== undefined) {
      const target = path.resolve(ctx.cwd, input.file);
      if (path.extname(target).toLowerCase() !== '.fdl')
        throw new CliError('USAGE_INVALID_VALUE', 'Only .fdl files can be run this way', {
          pointer: '--file',
          hint: 'Convert it first: `initfinity convert <file> --to fdl`.',
        });
      const { flow: local } = await loadValid(ctx, target, input.file);
      inline = { name: local.name, definition: JSON.stringify(local) };
    }

    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    let id: string;
    let started: { executionId: string; status: string; flowId?: string; expiresAt?: string };
    let startHeaders: Headers;
    if (inline) {
      const r = await apiRequest(ctx, apiUrl, 'post', '/runs', {
        body: {
          definition: inline.definition,
          name: inline.name,
          ...(payload ? { payload } : {}),
          ...(input.target ? { target: input.target } : {}),
        },
        token: cred.token,
        idempotencyKey: keyFor(input['idempotency-key']),
      });
      started = r.data;
      startHeaders = r.headers;
      id = r.data.flowId;
      ctx.log(
        `note: inline run of ${input.file}; it uses your real hosted credentials, makes real outbound calls and counts against your run allowance. Nothing was saved to your flows; the run record is kept until ${r.data.expiresAt.slice(0, 16).replace('T', ' ')} UTC (read it with \`initfinity flows runs ${id}\`).`,
      );
    } else {
      ({ id } = await resolveRef(ctx, apiUrl, defined(input.flow, 'the flow argument')));
      const r = await apiRequest(ctx, apiUrl, 'post', '/flows/{id}/run', {
        params: { path: { id } },
        body: {
          ...(payload ? { payload } : {}),
          ...(input.target ? { target: input.target } : {}),
          ...(input.draft ? { draft: true } : {}),
        },
        token: cred.token,
        idempotencyKey: keyFor(input['idempotency-key']),
      });
      started = r.data;
      startHeaders = r.headers;
      if (input.draft)
        ctx.log(
          'note: draft run; it uses your real hosted credentials, makes real outbound calls and counts against your run allowance. The flow stays switched off.',
        );
    }
    const replayed = startHeaders.get('idempotent-replayed') === 'true';
    if (replayed)
      ctx.log(
        `note: this run was already started by an earlier call with the same idempotency key (${started.executionId})`,
      );
    const extra = inline ? { inline: true as const, expiresAt: started.expiresAt } : {};
    if (!input.wait)
      return {
        id,
        ...extra,
        replayed,
        executionId: started.executionId,
        status: started.status,
        result: null,
        error: null,
        durationMs: null,
      };

    const now = () => ctx.now?.() ?? Date.now();
    const deadline = now() + input.timeout * 1000;
    let last: Execution = { id: started.executionId, status: started.status, error: null };
    let delay = 500;
    while (!TERMINAL.has(last.status) && last.status !== 'waiting') {
      if (now() >= deadline) {
        throw new CliError(
          'RUN_TIMEOUT',
          `Run ${started.executionId} was still ${last.status} after ${input.timeout} seconds`,
          {
            hint: `It may still finish. Check \`initfinity flows runs ${id} --execution ${started.executionId}\`.`,
          },
        );
      }
      await sleepFor(ctx, delay);
      delay = Math.min(Math.round(delay * 1.5), 3000);
      ({ data: last } = await apiRequest(ctx, apiUrl, 'get', '/flows/{id}/executions/{executionId}', {
        params: { path: { id, executionId: started.executionId } },
        token: cred.token,
      }));
    }
    const out = {
      id,
      ...extra,
      replayed,
      executionId: started.executionId,
      status: last.status,
      result: last.result ?? null,
      error: last.error,
      durationMs: last.durationMs ?? null,
    };
    if (last.status === 'failed') {
      // The error text belongs to the flow, so it is shown but never trusted; the envelope carries the full record.
      throw new CliError(
        'RUN_FAILED',
        `Run ${started.executionId} failed${last.error ? `: ${last.error.slice(0, 300)}` : ''}`,
        { hint: 'Read the error above, or the run history with `initfinity flows runs`.' },
      );
    }
    return out;
  },
  render: (d) => {
    const head = `Run ${d.executionId}: ${d.status}${d.durationMs ? ` in ${d.durationMs} ms` : ''}`;
    return d.result ? `${head}\n${d.result}` : head;
  },
});
