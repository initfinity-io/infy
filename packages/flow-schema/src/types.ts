// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
/** Types for the initfinity.flow/1 format. The runtime ignores `layout`. */

export const FLOW_FORMAT = 'initfinity.flow/1' as const;

/** Any JSON value. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
/** A JSON Schema: a boolean, or an object of keywords. */
export type JsonSchema = boolean | { [keyword: string]: JsonValue };

/** What an edge carries: `data` (the default), `loop` (a back edge), or `error` (the failure path). */
export type EdgeKind = 'data' | 'loop' | 'error';

/** `from` and `to` are `node.port` strings. `kind` defaults to `data`. */
export interface FlowEdge {
  from: string;
  to: string;
  kind?: EdgeKind;
}

/**
 * How a node is retried: the attempt limit, `fixed` or `exponential` backoff, the delays, and optionally which error
 * codes to retry on.
 */
export interface RetryPolicy {
  max: number;
  backoff: 'fixed' | 'exponential';
  delayMs: number;
  maxDelayMs?: number;
  on?: string[];
}

/**
 * One node in a flow: its id, node type and version, configuration, extra capabilities, and per-node retry, cache,
 * and timeout settings.
 */
export interface FlowNode {
  id: string;
  type: string;
  version: number;
  config: { [key: string]: JsonValue };
  /** Extra capabilities beyond the node type's own `needs` (hosts for `net`, paths for `fs`). */
  needs?: { net?: string[]; fs?: { read?: string[]; write?: string[] }; env?: string[] };
  retry?: RetryPolicy;
  cache?: boolean | { ttlSec?: number };
  timeoutMs?: number;
  /** Marks the node as a taint sanitizer. */
  sanitize?: boolean;
  /** Executor override; only a stricter choice than the node type's default is honored. */
  executor?: string;
}

/** What starts a run: `manual`, `cron`, `webhook`, or `event`. */
export type TriggerKind = 'manual' | 'cron' | 'webhook' | 'event';

/** A way to start a flow: its kind, configuration, input mapping, idempotency settings, and concurrency policy. */
export interface FlowTrigger {
  id: string;
  kind: TriggerKind;
  config: { [key: string]: JsonValue };
  input?: { [flowInput: string]: string };
  idempotency?: { key: string; ttlSec?: number };
  /** What happens when fires arrive faster than runs finish. */
  concurrency?: TriggerConcurrency;
}

/**
 * How a trigger behaves when fires arrive faster than runs finish: the run limit, the overflow policy (`queue`,
 * `drop`, or `cancel-oldest`), and the queue depth.
 */
export interface TriggerConcurrency {
  max?: number;
  overflow?: 'queue' | 'drop' | 'cancel-oldest';
  queueDepth?: number;
}

/**
 * An MCP server a flow may call: an HTTP endpoint with an optional credential name, or a local program started over
 * stdio.
 */
export type McpServer =
  | { transport: 'http'; url: string; credential?: string }
  | { transport: 'stdio'; command: string; args?: string[] };

/**
 * Editor-only data stored beside a flow: node positions, viewport, decorators, background, and sticky notes. It
 * never affects a run.
 */
export interface FlowLayout {
  nodes?: { [id: string]: { x: number; y: number; [key: string]: JsonValue } };
  viewport?: { [key: string]: JsonValue };
  decorators?: JsonValue[];
  background?: { [key: string]: JsonValue };
  /** Sticky notes: `{ id, title, body, x, y }`. */
  notes?: JsonValue[];
}

/**
 * A node type the flow carries itself: its manifest as data and the module text that runs it, always untrusted.
 * The type id is `custom.<name>`; the runtime checks the rest (see `moduleLayer`).
 */
export interface FlowModule {
  manifest: { [key: string]: JsonValue };
  /** `export default defineNode({ run(inputs, ctx) { ... } })`. */
  code: string;
}

/** Limits on embedded modules, so a flow file stays a reasonable size and a run stays cheap to set up. */
export const MODULE_LIMITS = { count: 32, codeBytes: 65_536, totalBytes: 262_144 } as const;
/** A custom type id: `custom.` and a lowercase name. */
export const MODULE_TYPE = /^custom\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** An `initfinity.flow/1` document: its nodes, edges, inputs, outputs, triggers, MCP servers, and defaults. */
export interface Flow {
  format: typeof FLOW_FORMAT;
  id: string;
  name: string;
  /** Semver of the flow's own contract. */
  version?: string;
  description?: string;
  /** The flow may be listed and called as a tool, by an AI agent for example. It is never offered as one without this. */
  tool?: boolean;
  nodes: FlowNode[];
  edges: FlowEdge[];
  inputs?: { [name: string]: JsonSchema };
  outputs?: { [name: string]: JsonSchema };
  triggers?: FlowTrigger[];
  mcpServers?: { [name: string]: McpServer };
  /** Flow-wide default retry policy that nodes inherit and override. */
  retry?: RetryPolicy;
  /** Per-flow limit overrides, capped by the host. */
  limits?: { [limit: string]: number };
  /** Node types this flow defines, by type id. They run in the untrusted executor wherever the flow runs. */
  modules?: { [type: string]: FlowModule };
  layout?: FlowLayout;
}

/** Splits a `node.port` reference. Node ids may not contain a dot; the port is everything after the first one. */
export function parsePortRef(ref: string): { node: string; port: string } | null {
  const i = ref.indexOf('.');
  if (i <= 0 || i === ref.length - 1) return null;
  return { node: ref.slice(0, i), port: ref.slice(i + 1) };
}
