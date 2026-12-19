// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Command, Json, RunEvent } from '../events/index.js';
import { defined, lookup } from '../invariant.js';
import { INPUT_NODE, OUTPUT_NODE } from '../plan/index.js';
import { type Ctx, errorOf, settle } from './settle.js';
import { type Act, type ChildRun, initState, type RunState } from './state.js';
import { step } from './step.js';

const internal = (id: string): boolean => id.startsWith(`${INPUT_NODE}@`) || id.startsWith(`${OUTPUT_NODE}@`);
const lift = (prefix: string, id: string): string => `${prefix}/${id}`;

/** The child runs an activation owns: one for a subflow, one per unfinished item for a map. */
const runsOf = (act: Act): ChildRun[] => (act.child ? [act.child] : act.map ? Object.values(act.map.runs) : []);

/** The activation and child run that own a (possibly nested) activation id, if any. */
function ownerOf(state: RunState, id: string): { act: Act; c: ChildRun } | undefined {
  for (const act of Object.values(state.acts))
    for (const c of runsOf(act)) if (id.startsWith(`${c.prefix}/`)) return { act, c };
  return undefined;
}

/**
 * The activation with this (possibly nested) id, looking inside child runs.
 * @internal
 */
export function findAct(state: RunState, id: string): Act | undefined {
  const own = state.acts[id];
  if (own) return own;
  const owner = ownerOf(state, id);
  return owner ? findAct(owner.c.state, id.slice(owner.c.prefix.length + 1)) : undefined;
}

/** Every child run an activation owns that has not finished, so resume and awaiting lists can walk them. */
export const childRuns = runsOf;

const childPlan = (cx: Ctx, act: Act) => defined(lookup(cx.topo.nodes, act.node).plan.child, 'child plan');

/** Starts the child run of a subflow activation that just became ready. */
export function startChild(
  cx: Ctx,
  act: Act,
  inputs: { [port: string]: Json | Json[] | undefined },
  commands: Command[],
): void {
  const c: ChildRun = {
    state: initState(childPlan(cx, act).plan, cx.state.limits),
    prefix: act.id,
    inputs: inputs as { [port: string]: Json | undefined },
  };
  act.child = c;
  pump(cx, act, c, { type: 'RunStarted' }, commands);
}

/** The most items a map takes, matching the loop limit. */
export const MAX_MAP_ITEMS = 1000;
/** The most item runs a map keeps going at once. */
export const MAX_MAP_CONCURRENCY = 16;

/** Starts a map activation: one child run per item of `in`, up to `concurrency` at a time. */
export function startMap(
  cx: Ctx,
  act: Act,
  inputs: { [port: string]: Json | Json[] | undefined },
  commands: Command[],
): void {
  const node = lookup(cx.topo.nodes, act.node).plan;
  const items = inputs.in;
  const config = node.config as { concurrency?: unknown; onError?: unknown };
  const asked = Number(config.concurrency ?? 1);
  const bad = !Array.isArray(items)
    ? `The map's "in" must be a list, not ${items === null ? 'null' : typeof items}.`
    : items.length > MAX_MAP_ITEMS
      ? `A map takes at most ${MAX_MAP_ITEMS} items; this one has ${items.length}.`
      : undefined;
  if (bad !== undefined || !Array.isArray(items)) {
    failAct(cx, act, errorOf('map-input', bad ?? 'The map has no list to work on.'));
    return;
  }
  act.map = {
    items: items as Json[],
    next: 0,
    concurrency: Math.min(MAX_MAP_CONCURRENCY, Math.max(1, Number.isFinite(asked) ? Math.floor(asked) : 1)),
    onError: config.onError === 'continue' ? 'continue' : 'fail',
    runs: {},
    results: [],
    errors: [],
  };
  progress(cx, act, commands);
}

/** Routes an event addressed to a child activation (its id holds a `/`) into the owning child run. True when it was one. */
export function route(cx: Ctx, ev: RunEvent, commands: Command[]): boolean {
  const id = 'activation' in ev ? ev.activation : undefined;
  if (!id?.includes('/')) return false;
  const owner = ownerOf(cx.state, id);
  if (!owner || !['running', 'canceling', 'suspended', 'new'].includes(cx.state.status)) return true;
  const { act, c } = owner;
  const waking = act.status === 'suspended' && (ev.type === 'NodeResumed' || ev.type === 'TimerFired');
  if (act.status !== 'running' && !waking) return true;
  if (waking) {
    act.status = 'running';
    c.awaiting = undefined;
    cx.state.running++;
    if (cx.state.status === 'suspended') cx.state.status = 'running';
  }
  pump(cx, act, c, { ...ev, activation: id.slice(c.prefix.length + 1) } as RunEvent, commands);
  if (act.map) progress(cx, act, commands);
  return true;
}

/** Asks every child run of an activation to stop. */
export function cancelChildren(cx: Ctx, act: Act, reason: string | undefined, commands: Command[]): void {
  for (const c of runsOf(act)) {
    if (act.map && !act.map.runs[String(c.index)]) continue;
    pump(cx, act, c, { type: 'CancelRequested', reason } as RunEvent, commands);
  }
  if (act.map) progress(cx, act, commands);
}

/** Feeds one event to the child reducer; its events and outward commands are lifted into the parent's. */
export function pump(cx: Ctx, act: Act, c: ChildRun, first: RunEvent, commands: Command[]): void {
  const plan = childPlan(cx, act).plan;
  const queue: RunEvent[] = [first];
  while (queue.length > 0) {
    const r = step(plan, c.state, defined(queue.shift(), 'queue entry'));
    c.state = r.state;
    for (const e of r.events) {
      if (e.type === 'RunFinished' || ('activation' in e && internal(e.activation))) continue;
      cx.events.push(
        'activation' in e
          ? { ...e, activation: lift(c.prefix, e.activation), parent: act.id }
          : { ...e, parent: act.id },
      );
    }
    for (const cmd of r.commands) {
      if (cmd.type === 'Finish') finishChild(cx, act, c, cmd);
      else if (cmd.type === 'Invoke' && internal(cmd.activation.id)) {
        if (cmd.activation.node === INPUT_NODE)
          queue.push({ type: 'NodeCompleted', activation: cmd.activation.id, outputs: c.inputs });
        else {
          c.result = cmd.inputs as { [port: string]: Json | undefined };
          queue.push({ type: 'NodeCompleted', activation: cmd.activation.id, outputs: {} });
        }
      } else commands.push(liftCommand(c.prefix, act.node, cmd));
    }
  }
}

/** Ids take the parent activation as prefix; `node` takes the node path (`s/inner`). */
function liftCommand(prefix: string, nodePath: string, cmd: Command): Command {
  switch (cmd.type) {
    case 'Invoke':
      return {
        ...cmd,
        activation: {
          ...cmd.activation,
          id: lift(prefix, cmd.activation.id),
          node: lift(nodePath, cmd.activation.node),
        },
      };
    case 'Admit':
    case 'Cancel':
    case 'Sleep':
      return { ...cmd, activation: lift(prefix, cmd.activation) };
    default:
      return cmd;
  }
}

/** Ends an activation in failure. */
function failAct(cx: Ctx, act: Act, error: ReturnType<typeof errorOf>): void {
  if (act.status === 'running') cx.state.running--;
  cx.events.push({ type: 'NodeFailed', activation: act.id, error });
  settle(cx, act, 'failed', undefined, error);
}

/** A child run ended. A subflow activation ends with it; a map records the item's outcome and `progress` decides what is next. */
function finishChild(cx: Ctx, act: Act, c: ChildRun, fin: Extract<Command, { type: 'Finish' }>): void {
  if (act.map) return finishItem(act, c, fin);
  const wasRunning = act.status === 'running';
  if (cx.state.status === 'canceling') {
    if (wasRunning) cx.state.running--;
    act.status = 'canceled';
    cx.events.push({ type: 'NodeCanceled', activation: act.id, forced: false });
    return;
  }
  if (wasRunning) cx.state.running--;
  if (fin.status === 'succeeded') {
    cx.events.push({ type: 'NodeCompleted', activation: act.id, outputs: c.result ?? {} });
    settle(cx, act, 'completed', c.result ?? {});
  } else if (fin.status === 'failed') {
    const e = fin.error;
    const error = errorOf(
      'subflow-failed',
      `Subflow ${act.node} failed at ${e?.node ?? 'unknown'}: ${e?.message ?? ''}`,
      { node: e?.node ?? '', code: e?.slug ?? '', message: e?.message ?? '' },
    );
    cx.events.push({ type: 'NodeFailed', activation: act.id, error });
    settle(cx, act, 'failed', undefined, error);
  } else if (fin.status === 'suspended') {
    act.status = 'suspended';
    c.awaiting = (fin.awaiting ?? []).map((id) => lift(c.prefix, id));
  } else act.status = 'canceled';
}

/** One item of a map ended: keep its result or its error, and drop the finished run. */
function finishItem(act: Act, c: ChildRun, fin: Extract<Command, { type: 'Finish' }>): void {
  const m = defined(act.map, 'map');
  const index = defined(c.index, 'item index');
  if (fin.status === 'suspended') {
    c.awaiting = (fin.awaiting ?? []).map((id) => lift(c.prefix, id));
    return;
  }
  delete m.runs[String(index)];
  if (fin.status === 'succeeded') m.results[index] = (c.result?.result ?? null) as Json;
  else if (fin.status === 'failed') {
    const e = fin.error;
    const info = { index, node: e?.node ?? '', slug: e?.slug ?? '', message: e?.message ?? '' };
    if (m.onError === 'fail') m.failing ??= info;
    else {
      m.results[index] = null;
      m.errors.push({ index, code: info.slug, message: info.message, node: info.node });
    }
  }
  // A canceled item (by a failing sibling or by a canceled run) leaves no result.
}

/** After any item event (an item that waits for a person keeps its place among the `concurrency` in flight): stop on failure, start more items, finish when all are done, or suspend when only suspended items remain. */
function progress(cx: Ctx, act: Act, commands: Command[]): void {
  const m = defined(act.map, 'map');
  if (act.status !== 'running' && act.status !== 'suspended') return;
  const live = (): ChildRun[] => Object.values(m.runs);
  if (cx.state.status === 'canceling') {
    if (live().length === 0) {
      if (act.status === 'running') cx.state.running--;
      act.status = 'canceled';
      cx.events.push({ type: 'NodeCanceled', activation: act.id, forced: false });
    }
    return;
  }
  if (m.failing) {
    for (const c of live()) {
      if (c.state.status !== 'canceling') pump(cx, act, c, { type: 'CancelRequested', reason: 'user' }, commands);
    }
    if (live().length === 0) {
      const f = m.failing;
      failAct(
        cx,
        act,
        errorOf('map-failed', `Item ${f.index} of ${act.node} failed at ${f.node}: ${f.message}`, {
          index: f.index,
          node: f.node,
          code: f.slug,
          message: f.message,
        }),
      );
    }
    return;
  }
  const active = (): number => live().filter((c) => !c.awaiting?.length).length;
  const plan = childPlan(cx, act);
  while (!m.failing && m.next < m.items.length && live().length < m.concurrency) {
    const index = m.next++;
    const c: ChildRun = {
      state: initState(plan.plan, cx.state.limits),
      prefix: `${act.id}#${index}`,
      inputs: Object.fromEntries(
        plan.inputs.map((name) => [name, (name === 'index' ? index : m.items[index]) as Json]),
      ),
      index,
    };
    m.runs[String(index)] = c;
    pump(cx, act, c, { type: 'RunStarted' }, commands);
    if ((cx.state.status as string) === 'canceling') return;
  }
  if (m.failing) return progress(cx, act, commands);
  if (m.next >= m.items.length && live().length === 0) {
    const outputs = { out: m.results.map((r) => r ?? null), errors: m.errors };
    if (act.status === 'running') cx.state.running--;
    cx.events.push({ type: 'NodeCompleted', activation: act.id, outputs });
    settle(cx, act, 'completed', outputs);
    return;
  }
  if (act.status === 'running' && active() === 0 && live().length > 0) {
    act.status = 'suspended';
    cx.state.running--;
  }
}
