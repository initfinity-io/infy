import { z } from 'zod/v4';
import { apiRequest, resolveApiUrl, resolveCredential } from '../../api.js';
import { type CommandContext, defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { apiUrlInput, execution, FLOW_ID, flowRef, resolveRef } from './shared.js';
export const flowsRuns = defineCommand({
  path: ['flows', 'runs'],
  summary: 'Show recent runs of a cloud flow',
  description:
    'Lists the most recent runs with their status, newest first. Pass --execution to read one run in full, including its result.',
  keywords: ['executions', 'history', 'logs', 'results', 'status', 'cloud'],
  examples: [{ cmd: 'initfinity flows runs 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c', why: 'See the latest runs' }],
  input: z.object({
    flow: flowRef,
    limit: z.coerce.number().int().min(1).max(50).default(20).meta({ description: 'Runs to list (1 to 50)' }),
    execution: z.string().optional().meta({ description: 'Show this one run in full' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({ id: z.string(), executions: z.array(execution).optional(), execution: execution.optional() }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['executions:read'],
  untrusted: ['executions[].error', 'execution.error', 'execution.result'],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { id } = await resolveRef(ctx, apiUrl, input.flow);
    if (input.execution !== undefined) {
      if (!FLOW_ID.test(input.execution))
        throw new CliError('USAGE_INVALID_VALUE', `Not an execution id: ${input.execution}`, {
          pointer: '--execution',
        });
      const { data } = await apiRequest(ctx, apiUrl, 'get', '/flows/{id}/executions/{executionId}', {
        params: { path: { id, executionId: input.execution } },
        token: cred.token,
      });
      return { id, execution: data };
    }
    const { data } = await apiRequest(ctx, apiUrl, 'get', '/flows/{id}/executions', {
      params: { path: { id }, query: { limit: input.limit } },
      token: cred.token,
    });
    return { id, executions: data.executions };
  },
  render: (d) => {
    if (d.execution)
      return `${d.execution.id}  ${d.execution.status}${d.execution.draft ? '  (draft)' : ''}\n${d.execution.error ?? ''}${d.execution.result ?? ''}`.trimEnd();
    if (!d.executions?.length) return 'No runs yet.';
    return d.executions
      .map(
        (e) =>
          `${(e.createdAt ?? '').slice(0, 19).replace('T', ' ')}  ${e.id}  ${e.status.padEnd(9)}  ${e.durationMs ?? '-'} ms${e.draft ? '  (draft)' : ''}${e.error ? `  ${e.error.slice(0, 80)}` : ''}`,
      )
      .join('\n');
  },
});

const LOG_POLL_MIN_MS = 2000;

const LOG_POLL_MAX_MS = 15_000;

const LOG_MAX_FAILURES = 5;

/** Waits `ms`, or less when the person presses Ctrl-C, so a follow ends at once. */
function waitFor(ctx: CommandContext, ms: number): Promise<void> {
  if (ctx.sleep) return ctx.sleep(ms);
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      ctx.signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    ctx.signal?.addEventListener('abort', done, { once: true });
  });
}

const logEvent = z.object({
  id: z.string(),
  status: z.string(),
  error: z.string().nullable(),
  durationMs: z.number().nullable().optional(),
  draft: z.boolean().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

export const flowsLogs = defineCommand({
  path: ['flows', 'logs'],
  summary: 'Show runs of a cloud flow as they happen',
  description:
    'Prints the latest runs oldest first, one line each (status, duration, first part of any error). With --follow it keeps checking and prints a line whenever a run starts or changes status, backing off from 2 to 15 seconds while nothing happens, until Ctrl-C or --timeout. ' +
    'This is a status tail: the cloud stores a run\'s status, result and error but no per-node log, so there is nothing finer to show yet. Read one run in full with `flows runs --execution`. With JSON output every line is {"event":"run","flowId","execution"} and the last is {"event":"end","reason","events"}.',
  keywords: ['tail', 'follow', 'stream', 'watch', 'status', 'runs', 'executions', 'cloud', 'monitor'],
  examples: [
    { cmd: 'initfinity flows logs 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c', why: 'See the last 10 runs' },
    {
      cmd: 'initfinity flows logs 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c --limit 3',
      why: 'See the last 3 runs (add --follow to keep watching; examples are run by the tests, which cannot wait)',
    },
  ],
  input: z.object({
    flow: flowRef,
    follow: z.boolean().default(false).meta({ description: 'Keep checking and print new runs and status changes' }),
    limit: z.coerce.number().int().min(1).max(50).default(10).meta({ description: 'Runs to show first (1 to 50)' }),
    timeout: z.coerce
      .number()
      .int()
      .min(1)
      .max(3600)
      .default(600)
      .meta({ description: 'With --follow, stop after this many seconds (default 600)' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({ id: z.string(), events: z.number(), reason: z.enum(['done', 'timeout', 'interrupted']) }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED'],
  scopes: ['executions:read'],
  untrusted: ['execution.error'],
  effect: 'read',
  idempotent: true,
  silent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { id } = await resolveRef(ctx, apiUrl, input.flow);
    const write = ctx.stdio?.write ?? ctx.log;
    const machine = ctx.machine ?? true;
    const now = () => ctx.now?.() ?? Date.now();

    const seen = new Map<string, string>();
    let events = 0;
    const emit = (e: z.infer<typeof logEvent>) => {
      seen.set(e.id, e.status);
      events++;
      if (machine) write(JSON.stringify({ event: 'run', flowId: id, execution: e, untrusted: ['execution.error'] }));
      else
        write(
          `${(e.updatedAt ?? e.createdAt ?? '').slice(0, 19).replace('T', ' ')}  ${e.id}  ${e.status.padEnd(9)}  ${e.durationMs ?? '-'} ms${e.draft ? '  (draft)' : ''}${e.error ? `  ${e.error.slice(0, 120).replace(/\s+/g, ' ')}` : ''}`,
        );
    };
    const fetchRuns = async (limit: number) =>
      (
        await apiRequest(ctx, apiUrl, 'get', '/flows/{id}/executions', {
          params: { path: { id }, query: { limit } },
          token: cred.token,
        })
      ).data.executions;
    const finish = (reason: 'done' | 'timeout' | 'interrupted') => {
      if (machine) write(JSON.stringify({ event: 'end', reason, events }));
      else if (input.follow)
        ctx.log(
          reason === 'timeout' ? `Stopped after ${input.timeout} seconds.` : reason === 'interrupted' ? 'Stopped.' : '',
        );
      return { id, events, reason };
    };

    for (const e of [...(await fetchRuns(input.limit))].reverse()) emit(e);
    if (!input.follow) return finish('done');

    const deadline = now() + input.timeout * 1000;
    let delay = LOG_POLL_MIN_MS;
    let failures = 0;
    while (!ctx.signal?.aborted) {
      const remaining = deadline - now();
      if (remaining <= 0) return finish('timeout');
      await waitFor(ctx, Math.min(delay, remaining));
      if (ctx.signal?.aborted) break;
      let runs: z.infer<typeof logEvent>[];
      try {
        runs = await fetchRuns(50);
        failures = 0;
      } catch (err) {
        // A dropped connection or a rate limit should not end a long tail; anything else (sign-in, a deleted flow) should.
        if (
          !(err instanceof CliError) ||
          (err.code !== 'NETWORK' && err.code !== 'RATE_LIMITED') ||
          ++failures >= LOG_MAX_FAILURES
        )
          throw err;
        ctx.log(`warning: ${err.message}; trying again`);
        delay = Math.min(delay * 2, LOG_POLL_MAX_MS);
        continue;
      }
      let changed = false;
      for (const e of [...runs].reverse()) {
        if (seen.get(e.id) === e.status) continue;
        emit(e);
        changed = true;
      }
      delay = changed ? LOG_POLL_MIN_MS : Math.min(Math.round(delay * 1.5), LOG_POLL_MAX_MS);
    }
    return finish('interrupted');
  },
});

export const flowsSchedules = defineCommand({
  path: ['flows', 'schedules'],
  summary: 'List the schedules your live flows run on',
  description:
    'Shows each schedule the platform will really fire: the cron expression (UTC), when it last ran and when it runs next, soonest first. A schedule comes from an interval node in the flow, so you change it by editing the flow; a flow that is switched off has none. Pass a flow to see only its schedules.',
  keywords: ['cron', 'interval', 'timer', 'next run', 'recurring', 'cloud'],
  examples: [
    { cmd: 'initfinity flows schedules', why: 'See what runs next' },
    { cmd: 'initfinity flows schedules 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c', why: 'Only one flow' },
  ],
  input: z.object({
    flow: z.string().optional().meta({
      positional: true,
      description: 'A flow id, or a .fdl file that is linked to one (default: all your flows)',
    }),
    limit: z.coerce.number().int().min(1).max(100).default(50).meta({ description: 'Schedules to list (1 to 100)' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({
    apiUrl: z.string(),
    schedules: z.array(
      z.object({
        flowId: z.string(),
        flowName: z.string(),
        nodeId: z.string(),
        cron: z.string(),
        enabled: z.boolean(),
        lastRunAt: z.string().nullable(),
        nextRunAt: z.string(),
      }),
    ),
  }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:read'],
  untrusted: ['schedules[].flowName', 'schedules[].nodeId'],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const flow = input.flow === undefined ? undefined : (await resolveRef(ctx, apiUrl, input.flow)).id;
    const { data } = await apiRequest(ctx, apiUrl, 'get', '/schedules', {
      params: { query: { limit: input.limit, flow } },
      token: cred.token,
    });
    return { apiUrl, schedules: data.schedules };
  },
  render: (d) =>
    d.schedules.length
      ? d.schedules
          .map(
            (s) =>
              `${s.nextRunAt.slice(0, 16).replace('T', ' ')} UTC  ${s.cron.padEnd(14)}  ${s.flowName}  (${s.flowId})${s.enabled ? '' : '  paused'}`,
          )
          .join('\n')
      : 'No schedules. Only flows that are switched on and have an interval node are scheduled.',
});
