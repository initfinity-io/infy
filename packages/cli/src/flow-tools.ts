// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { Flow } from '@initfinity/flow-schema';
import type { Logged, RunHandle } from '@initfinity/runtime';
import type { McpTool } from '@initfinity/toolchain';
import type { CommandContext } from './define.js';
import { CliError } from './errors.js';
import { expandPaths, reportPath } from './flowpaths.js';
import type { LocalGrants } from './local-host.js';
import { compileLocal, errorText, type LocalFlow, runError } from './local-run.js';
import { planFlowV1 } from './plan-v1.js';
import { loadFlowV1 } from './v1-flow.js';

/** The tool `infy mcp serve` adds to answer a run that waits; no flow may take its name. */
export const RESUME_TOOL = 'resume';

export interface FlowTool {
  tool: McpTool;
  flow: Flow;
  /** The file as people read it, relative to the working directory when inside it. */
  file: string;
  /** What the flow may do: its permissions and the hosts it calls. */
  needs: string[];
  hosts: string[];
}
export interface Skipped {
  file: string;
  reason: string;
}

/**
 * The flows that ask to be tools (`tool: true`), by path or folder. A flow that asks but cannot be one is in `skipped`
 * with the reason, and so is a file that was named but does not ask. Other flows in a folder are left out in silence.
 */
export async function findTools(
  ctx: CommandContext,
  paths: readonly string[],
): Promise<{ tools: FlowTool[]; skipped: Skipped[] }> {
  const [{ mcpToolOf }, std] = await Promise.all([import('@initfinity/toolchain'), import('@initfinity/nodes-std')]);
  const named = new Set(paths.map((p) => path.resolve(ctx.cwd, p)));
  const tools: FlowTool[] = [];
  const skipped: Skipped[] = [];
  for (const abs of await expandPaths(ctx, paths)) {
    const file = reportPath(abs, ctx.cwd);
    const skip = (reason: string) => void skipped.push({ file, reason });
    let flow: Flow;
    try {
      ({ flow } = await loadFlowV1(ctx, abs));
    } catch (e) {
      skip(e instanceof Error ? e.message : String(e));
      continue;
    }
    if (flow.tool !== true) {
      if (named.has(abs))
        skip('The flow does not ask to be a tool. Add tool: true to it (in FDL, tool=true on its first line).');
      continue;
    }
    const { tool, diagnostics } = mcpToolOf(flow);
    if (!tool) {
      skip(diagnostics.map((d) => `${d.message} (${d.code})`).join(' '));
      continue;
    }
    if (tool.name === RESUME_TOOL) {
      skip(`The name "${RESUME_TOOL}" is taken by the tool that answers a waiting run. Give the flow another id.`);
      continue;
    }
    const first = tools.find((t) => t.tool.name === tool.name);
    if (first) {
      skip(`The tool name "${tool.name}" is already used by ${first.file}. Give one of the flows another id.`);
      continue;
    }
    const plan = await planFlowV1(flow, std.stdRegistry());
    if (!plan.declaration) {
      const errors = plan.diagnostics.filter((d) => d.severity === 'error');
      skip(errors.map((d) => `${d.message} (${d.code})`).join(' '));
      continue;
    }
    tools.push({ tool, flow, file, needs: plan.declaration.needs, hosts: plan.declaration.hosts });
  }
  return { tools, skipped };
}

/** The error for a call that found no tool to use, with the reason for each file that was left out. */
export function noTools(skipped: readonly Skipped[]): CliError {
  const why = skipped.map((s) => `${s.file}: ${s.reason}`).join(' ');
  return new CliError('NOT_FOUND', `No flow here can be used as a tool.${why ? ` ${why}` : ''}`, {
    hint: 'A flow becomes a tool with tool: true and declared inputs or outputs. A folder is searched for .fdl, .flow, and .flob files; name a .json file itself.',
  });
}

/** What came of one tool call. Everything but `succeeded` is an answer for the caller to act on, not a crash. */
export type ToolOutcome =
  | { status: 'succeeded'; runId: string; outputs: Record<string, unknown> }
  | { status: 'suspended'; runId: string; waiting: Array<{ activation: string; prompt: unknown }>; message?: string }
  | { status: 'failed' | 'canceled'; runId: string; error: { code: string; message: string; node?: string } }
  | { status: 'invalid-input'; error: { code: string; message: string } }
  | { status: 'unknown-run'; error: { code: string; message: string } };

/**
 * Runs flows as tools. Each flow is read and compiled once, with the permissions given at the start, so an edit to the
 * file later cannot widen what a caller may do. Only runs that this object started can be answered.
 */
export interface ToolRunner {
  tools: FlowTool[];
  call(name: string, args: unknown, onStart?: (cancel: () => void) => void): Promise<ToolOutcome>;
  answer(
    runId: string,
    answer: unknown,
    activation?: string,
    onStart?: (cancel: () => void) => void,
  ): Promise<ToolOutcome>;
  dispose(): void;
}

export async function createToolRunner(
  ctx: CommandContext,
  found: readonly FlowTool[],
  grants: LocalGrants,
): Promise<{ runner: ToolRunner; skipped: Skipped[] }> {
  const [rt, host] = await Promise.all([import('@initfinity/runtime'), import('@initfinity/host-node')]);
  const store =
    (ctx.runStore as ReturnType<typeof host.fileRunStore> | undefined) ??
    host.fileRunStore(path.join(ctx.cwd, '.infy', 'runs'));
  const ready = new Map<string, FlowTool & { local: LocalFlow }>();
  const skipped: Skipped[] = [];
  for (const t of found) {
    const local = await compileLocal(ctx, t.flow, grants);
    if (local.plan) ready.set(t.tool.name, { ...t, local });
    else {
      local.host.dispose();
      skipped.push({ file: t.file, reason: local.errors.map((d) => `${errorText(d)} (${d.code})`).join(' ') });
    }
  }
  /** Runs that wait for an answer, by run id. */
  const waiting = new Map<string, { tool: string; activations: string[] }>();

  const settle = async (name: string, runId: string, handle: RunHandle): Promise<ToolOutcome> => {
    const r = await handle.done;
    const { flow } = ready.get(name) as FlowTool;
    if (r.status === 'suspended') {
      const activations = r.awaiting ?? [];
      waiting.set(runId, { tool: name, activations });
      const asked = (id: string): unknown =>
        (
          r.events.filter((e: Logged) => e.type === 'NodeSuspended' && e.activation === id).at(-1) as
            | { prompt?: unknown }
            | undefined
        )?.prompt ?? null;
      return {
        status: 'suspended',
        runId,
        waiting: activations.map((activation) => ({ activation, prompt: asked(activation) })),
        ...(r.resumeError ? { message: r.resumeError.message } : {}),
      };
    }
    if (r.status !== 'succeeded') {
      const error = runError(r) ?? { code: r.status, message: `The run was ${r.status}.` };
      return { status: r.status === 'canceled' ? 'canceled' : 'failed', runId, error };
    }
    const { outputs, problems } = rt.flowOutputs(flow, r.state.outputs as never);
    if (problems.length > 0)
      return {
        status: 'failed',
        runId,
        error: {
          code: 'output-mismatch',
          message: `The outputs do not fit what the flow declares. ${problems.join(' ')}`,
        },
      };
    return { status: 'succeeded', runId, outputs };
  };

  const runner: ToolRunner = {
    tools: [...ready.values()],
    async call(name, args, onStart) {
      const t = ready.get(name);
      if (!t?.local.plan) throw new CliError('NOT_FOUND', `Unknown tool: ${name}`);
      const checked = rt.validateInputs(t.flow.inputs, args, { mode: 'strict' });
      if (!checked.ok)
        return {
          status: 'invalid-input',
          error: {
            code: checked.diagnostics[0]?.code ?? 'IF2102',
            message: checked.diagnostics.map((d) => d.message).join(' '),
          },
        };
      const runId = `t-${(ctx.now?.() ?? Date.now()).toString(36)}-${randomBytes(4).toString('hex')}`;
      const handle = await host.runFlow(t.local.plan, t.local.host, { runId, store, inputs: checked.inputs });
      onStart?.(() => handle.cancel());
      return settle(name, runId, handle);
    },
    async answer(runId, answer, activation, onStart) {
      const w = waiting.get(runId);
      const t = w && ready.get(w.tool);
      const id = activation ?? w?.activations[0];
      if (!w || !t?.local.plan || id === undefined || !w.activations.includes(id))
        return {
          status: 'unknown-run',
          error: { code: 'NOT_FOUND', message: 'No run with that runId and activation is waiting for an answer here.' },
        };
      waiting.delete(runId); // so two answers cannot continue one run twice
      const handle = await host.runFlow(t.local.plan, t.local.host, {
        runId,
        store,
        resume: true,
        answer: { activation: id, answer: answer as never },
      });
      onStart?.(() => handle.cancel());
      return settle(w.tool, runId, handle);
    },
    dispose() {
      for (const t of ready.values()) t.local.host.dispose();
    },
  };
  return { runner, skipped };
}
