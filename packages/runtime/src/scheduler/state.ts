// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { ErrorInfo, Json, RunStatus } from '../events/index.js';
import type { Plan } from '../plan/index.js';
import { DEFAULT_LIMITS, type Limits } from './limits.js';

/** Source labels a value carries and the node path that carried them. */
export interface Taint {
  labels: string[];
  path: string[];
}

/** What an edge holds once its source settles. */
export type Delivery = { skip: true } | { skip?: false; value: Json; taint?: Taint };

/** Where an activation is in its life: waiting, running, asleep, suspended for input, or finished one way or another. */
export type ActStatus =
  | 'pending'
  | 'running'
  | 'sleeping'
  | 'suspended'
  | 'canceled'
  | 'completed'
  | 'failed'
  | 'skipped';

/** The state of one activation: its id, node, wave, iteration, status, attempt, outputs, error, and taint. */
export interface Act {
  id: string;
  node: string;
  wave: number;
  iteration: number[];
  status: ActStatus;
  /** Current attempt, 1-based. */
  attempt?: number;
  /** Set while suspended: what a timeout delivers, or absent to fail with approval-timeout. */
  onTimeout?: { [port: string]: Json | undefined };
  hasTimeout?: boolean;
  /** Output ports that delivered a value (absent key = skip). */
  out?: { [port: string]: Json };
  error?: ErrorInfo;
  /** Taint of the inputs at dispatch, and of the outputs once completed. */
  inTaint?: Taint;
  taint?: Taint;
  /** Waiting for approval to run a sink with tainted input; set once approved. */
  taintGate?: boolean;
  cleared?: boolean;
  /** The child run of a subflow activation. */
  child?: ChildRun;
  /** The per-item child runs of a map activation. */
  map?: MapRun;
}

/** One child run: its reducer state, the id prefix it lives under, what it was started with, and what it returned. */
export interface ChildRun {
  state: RunState;
  prefix: string;
  inputs: { [port: string]: Json | undefined };
  result?: { [port: string]: Json | undefined };
  awaiting?: string[];
  /** For a map item: its position in the input list. */
  index?: number;
}

/** A map activation: the items, how far it has started, the child runs still going, and what it has collected. */
export interface MapRun {
  items: Json[];
  /** The index of the next item to start. */
  next: number;
  concurrency: number;
  onError: 'fail' | 'continue';
  /** Child runs not yet finished, by item index. */
  runs: { [index: string]: ChildRun };
  results: Json[];
  errors: Json[];
  /** Set once an item has failed under `onError: fail`; the map ends in failure when the rest have stopped. */
  failing?: { index: number; node: string; slug: string; message: string };
}

/** A failure recorded on a run: the node and activation it came from, and whether an error edge handled it. */
export interface Failure extends ErrorInfo {
  node: string;
  activation: string;
  /** True when an error edge took the failure. */
  handled: boolean;
}

/** Plain JSON so a run can be saved, resumed and replayed. */
export interface RunState {
  planHash: string;
  status: 'new' | 'running' | 'canceling' | RunStatus;
  /** Set while canceling: how the run ends once running activations stop. */
  cancelReason?: 'user' | 'run-timeout';
  limits: Limits;
  acts: { [id: string]: Act };
  /** Forward-edge deliveries keyed `<edge>|<wave>|<vector>`. */
  fwd: { [key: string]: Delivery };
  /** Loop-edge deliveries keyed by the target's vector. */
  loopIn: { [key: string]: Delivery };
  counts: { [node: string]: number };
  running: number;
  /** Last admitted wave per stream node. */
  waves: { [stream: string]: number };
  /** Emits waiting for a free wave slot, oldest first. */
  emitQueue: { [stream: string]: Array<{ outputs: { [port: string]: Json | undefined } }> };
  /** Last value each `node.port` delivered. Skips are absent. */
  outputs: { [ref: string]: Json };
  failures: Failure[];
  /** Derived index: pending activation ids per node, pruned lazily (a settled id may linger). */
  pendingBy: { [node: string]: string[] };
  /** Nodes whose pending activations must be re-checked: new activations, new deliveries, or a start blocked by the concurrency limit. */
  dirty: { [node: string]: true };
}

/** The state of a run before any event: empty, at the plan's hash, with the given limits. */
export function initState(plan: Plan, limits: Partial<Limits> = {}): RunState {
  return {
    planHash: plan.hash,
    status: 'new',
    limits: { ...DEFAULT_LIMITS, ...limits },
    acts: {},
    fwd: {},
    loopIn: {},
    counts: {},
    running: 0,
    waves: {},
    emitQueue: {},
    outputs: {},
    failures: [],
    pendingBy: {},
    dirty: {},
  };
}

export const vecKey = (v: number[]): string => v.join('.');
export const actId = (node: string, wave: number, v: number[]): string =>
  `${node}@${wave}.${v.length === 0 ? '0' : vecKey(v)}`;
export const edgeKey = (edge: number, wave: number, v: number[]): string => `${edge}|${wave}|${vecKey(v)}`;
