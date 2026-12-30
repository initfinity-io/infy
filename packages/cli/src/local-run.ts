// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import type { Diagnostic, Flow } from '@initfinity/flow-schema';
import type { NodeHost } from '@initfinity/host-node';
import type { Plan, RunResult } from '@initfinity/runtime';
import type { CommandContext } from './define.js';
import { type LocalGrants, localHostOptions } from './local-host.js';
import { withModules } from './modules-v1.js';
import { withDeclareHint, withGrantHint } from './permission-hint.js';

export interface LocalFlow {
  /** Free it with `dispose` when no run needs it. */
  host: NodeHost;
  /** Set only when there are no errors. */
  plan?: Plan;
  errors: Diagnostic[];
}

/** Compiles a flow for this machine, on a host that has only the given permissions. */
export async function compileLocal(ctx: CommandContext, flow: Flow, grants: LocalGrants): Promise<LocalFlow> {
  const [rt, std, hostPkg] = await Promise.all([
    import('@initfinity/runtime'),
    import('@initfinity/nodes-std'),
    import('@initfinity/host-node'),
  ]);
  const nodes = std.stdImpls() as Record<string, unknown>;
  const modules = withModules(rt, flow as never, std.stdRegistry(), nodes);
  const host = hostPkg.createNodeHost({ nodes: nodes as never, ...localHostOptions(grants, ctx as never, hostPkg) });
  const compiled = rt.compile(flow, modules.registry, host.info);
  const errors = [
    ...modules.diagnostics,
    ...compiled.diagnostics.filter((d) => d.severity === 'error'),
  ] as Diagnostic[];
  return { host, errors, ...(compiled.plan && errors.length === 0 ? { plan: compiled.plan } : {}) };
}

/** The message of a compile error, with the flag that would allow it when a permission is what is missing. */
export const errorText = (d: Pick<Diagnostic, 'code' | 'message' | 'found'>): string =>
  d.code === 'IF1201' ? withGrantHint(d.message, d.found) : d.message;

/** Why a run failed. The permission a node asked for is read from its own failure event, because the run-level error does not carry it. */
export function runError(
  r: Pick<RunResult, 'error' | 'events'>,
): { code: string; slug: string; message: string; node: string } | undefined {
  if (!r.error) return undefined;
  const { code, slug, message, node } = r.error;
  const failed = r.events.find((e) => e.type === 'NodeFailed' && e.activation.startsWith(`${node}@`)) as
    | { error?: { data?: { grant?: unknown } } }
    | undefined;
  return { code, slug, message: withGrantHint(withDeclareHint(message, node), failed?.error?.data?.grant), node };
}

/** Cancels a run when the person stops the command (Ctrl-C). Returns the function that stops listening. */
export function cancelOnStop(signal: AbortSignal | undefined, cancel: () => void): () => void {
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  return () => signal?.removeEventListener('abort', cancel);
}
