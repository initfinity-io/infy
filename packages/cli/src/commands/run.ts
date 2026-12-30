// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import { z } from 'zod/v4';
import { defineCommand } from '../define.js';
import { CliError } from '../errors.js';
import { HOST_NOT_DECLARED, undeclaredHosts } from '../host-needs.js';
import { runInputs } from '../input-check.js';
import { cancelOnStop, compileLocal, errorText, runError } from '../local-run.js';
import { msg } from '../run-messages.js';
import { grantFlags } from '../tool-flags.js';
import { jsonArg, loadFlowV1 } from '../v1-flow.js';

/** What the caller should do next (see the exit code table in `docs.ts`): run outcomes are 10 to 13, findings are 3. */
export const RUN_EXIT = {
  succeeded: 0,
  invalid: 3,
  failed: 10,
  suspended: 11,
  canceled: 12,
  'permission-needed': 13,
} as const;
export type RunOutcome = keyof typeof RUN_EXIT;

const diag = z.object({ code: z.string(), severity: z.string(), message: z.string(), node: z.string().optional() });
export const runOutput = z.object({
  runId: z.string(),
  status: z.enum(['succeeded', 'failed', 'suspended', 'canceled', 'invalid', 'permission-needed']),
  /** The last value of every `node.port`. */
  outputs: z.record(z.string(), z.unknown()),
  /** The outputs the flow declares, by name, when edges to `$output.<name>` say where they come from. */
  result: z.record(z.string(), z.unknown()).optional(),
  error: z.object({ code: z.string(), slug: z.string(), message: z.string(), node: z.string() }).optional(),
  awaiting: z.array(z.string()).optional(),
  diagnostics: z.array(diag),
  /** The trace records, as the engine produced them. */
  trace: z.array(z.unknown()),
  next: z.string().optional(),
});
type Output = z.infer<typeof runOutput>;

export interface RunStoreLike {
  load(id: string): Promise<unknown[]>;
}

export default defineCommand({
  path: ['run'],
  summary: 'Run a flow on this machine',
  description:
    'Runs an initfinity.flow/1 file on the local runtime. Every event is stored under .infy/runs so a run that stopped can continue with --resume. Model nodes (std.llm): with their own API key they need that credential in INFY_CRED_<NAME> and --allow-net for the endpoint host. Without one they need --allow-llm and use the server named by INFY_LLM_BASE_URL and INFY_LLM_MODEL (INFY_LLM_KEY if it wants one, INFY_LLM_PROVIDER=anthropic for Anthropic), else your signed-in account, whose token needs the ai:use scope. A server on this machine needs no extra setting; another private address needs INFY_LLM_ALLOW_PRIVATE=1.',
  keywords: ['execute', 'start', 'resume', 'continue', 'local'],
  examples: [
    { cmd: 'initfinity run flows/hello.json', why: 'Run a flow and print its outputs' },
    {
      cmd: 'initfinity run flows/hello.json --run-id first',
      why: 'Name the run so it can be resumed later with --resume',
    },
    { cmd: 'initfinity run flows/hello.json --allow-net api.example.test', why: 'Let the flow reach one host' },
  ],
  input: z.object({
    file: z.string().meta({ positional: true, description: 'Flow file (initfinity.flow/1 as JSON, FDL 1, or FLOB 1)' }),
    input: z.string().optional().meta({ description: 'Values for the flow inputs: a JSON object, or @file' }),
    on: z.string().optional().meta({
      description: 'Start as the named trigger fired with --payload; its input mapping fills the flow inputs',
    }),
    payload: z.string().optional().meta({ description: 'Trigger payload for --on: JSON, or @file' }),
    runId: z.string().optional().meta({ description: 'Name of the run in .infy/runs (default: a new one)' }),
    resume: z.boolean().default(false).meta({ description: 'Continue the stored run named by --run-id' }),
    answer: z.string().optional().meta({ description: 'Activation to answer when resuming a suspended run' }),
    answerValue: z.string().optional().meta({ description: 'JSON answer for --answer' }),
    ...grantFlags,
  }),
  output: runOutput,
  errors: ['NOT_FOUND', 'USAGE_INVALID_VALUE', 'USAGE_MISSING_ARGUMENT'],
  scopes: [],
  effect: 'write',
  idempotent: false,
  untrusted: ['outputs', 'result', 'error.message', 'trace', 'diagnostics[].message'],
  exitCode: (d: Output) => RUN_EXIT[d.status],
  async handler(input, ctx): Promise<Output> {
    if (input.resume && !input.runId)
      throw new CliError('USAGE_MISSING_ARGUMENT', msg('run.resumeNeedsId'), { pointer: '--resume' });
    const { flow } = await loadFlowV1(ctx, input.file);
    let given: unknown;
    if (input.input !== undefined) given = await jsonArg(ctx, input.input, '--input');
    let trigger: NonNullable<typeof flow.triggers>[number] | undefined;
    if (input.on !== undefined) {
      trigger = flow.triggers?.find((t) => t.id === input.on);
      if (!trigger)
        throw new CliError(
          'USAGE_INVALID_VALUE',
          msg('run.noTrigger', { id: input.on, have: (flow.triggers ?? []).map((t) => t.id).join(', ') || 'none' }),
          { pointer: '--on' },
        );
      const payload = input.payload === undefined ? null : await jsonArg(ctx, input.payload, '--payload');
      const { mapTriggerInput } = await import('@initfinity/runtime');
      given = { ...mapTriggerInput(trigger, payload as never), ...((given as object | undefined) ?? {}) };
    }
    const [rt, host] = await Promise.all([import('@initfinity/runtime'), import('@initfinity/host-node')]);
    // A resumed run keeps the inputs it started with.
    const checked = input.resume ? undefined : runInputs(rt, flow, given, trigger);
    if (checked && !checked.ok)
      throw new CliError(
        'USAGE_INVALID_VALUE',
        msg('run.badInputs', { problems: checked.diagnostics.map((d) => `${d.message} (${d.code})`).join(' ') }),
        { pointer: trigger && input.input === undefined ? '--payload' : '--input' },
      );
    const inputs = checked && Object.keys(checked.inputs).length > 0 ? checked.inputs : undefined;
    const { host: nh, plan, errors } = await compileLocal(ctx, flow, input);
    const shown = (list: typeof errors) =>
      list.map((d) => ({
        code: d.code,
        severity: d.severity,
        message: errorText(d),
        ...(d.node ? { node: d.node } : {}),
      }));
    const base = {
      runId: input.runId ?? `r-${(ctx.now?.() ?? Date.now()).toString(36)}`,
      outputs: {},
      trace: [] as unknown[],
    };
    if (!plan) {
      nh.dispose();
      const denied = errors.some((d) => d.code === 'IF1201');
      const codes = [...new Set(errors.map((d) => d.code))].join(', ');
      // Granting the host is only half of it when the flow does not declare it, so say both at once.
      const std = await import('@initfinity/nodes-std');
      const undeclared = denied ? undeclaredHosts(flow, std.stdRegistry(), std.FIXED_HOSTS) : [];
      return {
        ...base,
        status: denied ? 'permission-needed' : 'invalid',
        diagnostics: [
          ...shown(errors),
          ...undeclared.map((d) => ({
            code: HOST_NOT_DECLARED,
            severity: 'warning',
            message: d.message,
            node: d.node,
          })),
        ],
        next: msg(!denied ? 'run.invalid' : ctx.fixedGrants ? 'run.permissionServer' : 'run.permission', { codes }),
      };
    }

    const dir = path.join(ctx.cwd, '.infy', 'runs');
    const store = (ctx.runStore as ReturnType<typeof host.fileRunStore> | undefined) ?? host.fileRunStore(dir);
    if (input.resume && (await store.load(base.runId)).length === 0)
      throw new CliError('NOT_FOUND', msg('run.noRunToResume', { id: base.runId, dir }), { pointer: base.runId });
    const answer = input.answer
      ? { activation: input.answer, answer: input.answerValue === undefined ? null : JSON.parse(input.answerValue) }
      : undefined;
    const handle = await host.runFlow(plan, nh, {
      runId: base.runId,
      store,
      resume: input.resume,
      ...(inputs ? { inputs } : {}),
      ...(answer ? { answer } : {}),
    });
    let timedOut = false;
    const limit = ctx.runLimitMs;
    const timer = limit
      ? setTimeout(() => {
          timedOut = true;
          handle.cancel();
        }, limit)
      : undefined;
    const stopListening = cancelOnStop(ctx.signal, () => handle.cancel());
    const r = await handle.done.finally(() => {
      clearTimeout(timer);
      stopListening();
    });
    nh.dispose();
    const status = r.status as Output['status'];
    const error = runError(r);
    const result = rt.flowOutputs(flow, r.state.outputs as never).outputs;
    return {
      ...base,
      status,
      outputs: r.state.outputs as Record<string, unknown>,
      ...(Object.keys(result).length ? { result } : {}),
      trace: r.trace,
      diagnostics: [
        ...shown(checked?.warnings ?? []),
        ...r.diagnostics.map((d) => ({
          code: d.code,
          severity: d.severity,
          message: d.message,
          node: d.location,
        })),
      ],
      ...(error ? { error } : {}),
      ...(timedOut && limit ? { next: msg('run.timeLimit', { seconds: limit / 1000 }) } : {}),
      ...(r.awaiting?.length
        ? {
            awaiting: r.awaiting,
            next: msg('run.suspended', {
              awaiting: r.awaiting.join(', '),
              file: input.file,
              id: base.runId,
              first: r.awaiting[0] ?? '',
            }),
          }
        : {}),
    };
  },
  render: (d) =>
    [
      `${d.status}: ${d.runId}`,
      ...Object.entries(d.outputs).map(([k, v]) => `${k} = ${JSON.stringify(v)}`),
      ...Object.entries(d.result ?? {}).map(([k, v]) => `result.${k} = ${JSON.stringify(v)}`),
      ...(d.error ? [`error ${d.error.code}: ${d.error.message}`] : []),
      ...(d.status === 'permission-needed' || d.status === 'invalid'
        ? d.diagnostics
            .filter((x) => x.severity === 'error' || x.code === HOST_NOT_DECLARED)
            .map((x) => `${x.code}${x.node ? ` (${x.node})` : ''}: ${x.message}`)
        : []),
      ...(d.next ? [d.next] : []),
    ].join('\n'),
});
