// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import type { Blob, Credential, Json } from './types.js';

/** Where a node is running: the run id, the node id, the wave, the loop iteration path, and the attempt number. */
export interface RunInfo {
  runId: string;
  nodeId: string;
  wave: number;
  iteration: number[];
  attempt: number;
}

/** The logger a node gets as `ctx.log`: one method per level, each taking a message and optional JSON data. */
export interface Log {
  debug(msg: string, data?: Json): void;
  info(msg: string, data?: Json): void;
  warn(msg: string, data?: Json): void;
  error(msg: string, data?: Json): void;
}

/** Options for `ctx.fetch`: method, headers, body, an optional credential, and an abort signal. */
export interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array | Json;
  /** Credential handle from a `field.credential` config field; injected per its declared scheme. */
  auth?: Credential;
  signal?: AbortSignal;
}

/** The response from `ctx.fetch`, readable as text, JSON, or bytes. */
export interface FetchResponse {
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  text(): Promise<string>;
  json(): Promise<Json>;
  bytes(): Promise<Uint8Array>;
}

/** Blob storage for a node: store bytes, read them back whole, or stream them. */
export interface BlobApi {
  put(data: Uint8Array | AsyncIterable<Uint8Array>, opts: { mime: string }): Promise<Blob>;
  read(blob: Blob): Promise<Uint8Array>;
  stream(blob: Blob): AsyncIterable<Uint8Array>;
}

/**
 * Key-value state for a node. The top-level `get` and `set` are shared across the run; `node` is private to this
 * node.
 */
export interface StateApi {
  get(key: string): Promise<Json | undefined>;
  set(key: string, value: Json): Promise<void>;
  /** The node's own namespace, private to its node path. */
  node: { get(key: string): Promise<Json | undefined>; set(key: string, value: Json): Promise<void> };
}

/**
 * What a node passes to `ctx.suspend` to pause the run until something resumes it: a kind, optional data, and an
 * optional timeout.
 */
export interface SuspendRequest {
  kind: string;
  data?: Json;
  /** Fires this long after the node suspends and resumes it with `outputs` (such as a `timeout` port); without `outputs` the node fails with `approval-timeout`. */
  timeout?: { ms: number; outputs?: Record<string, Json> };
}

/** Host capabilities reachable through `ctx.cap(name)`. Hosts and extensions augment this interface. */
export interface Capabilities {}

/** The only surface a node sees. Members appear only when the node declares the matching `needs` and the host grants it. */
export interface Ctx<Config = Record<string, Json | Credential>> {
  readonly config: Config;
  readonly signal: AbortSignal;
  readonly log: Log;
  readonly run: RunInfo;
  readonly state: StateApi;
  /** Resolves the same value on replay, from the recorded effect. */
  now(): Promise<number>;
  random(): Promise<number>;
  /** `n` bytes (1 to 1024) from the host's secure random source, for keys, salts and IVs. Recorded, so a replay repeats them; never derive a secret from `random()`, which is a seeded generator. */
  randomBytes(n: number): Promise<Uint8Array>;
  /** Waits `ms` on the host clock (0 to 24 hours). Recorded, so a replay does not wait again; canceling the run interrupts it. */
  sleep(ms: number): Promise<void>;
  fetch?(url: string, init?: FetchInit): Promise<FetchResponse>;
  secrets?: { get(reference: string): Promise<Credential> };
  /** `needs: ['secrets:raw']` only, and only for first-party nodes. The text of a credential: use it for the one operation that needs it (a signature, a cipher key), never return it or log it. It is not recorded, and the host removes it from the trace and prompts. */
  reveal?(credential: Credential): Promise<string>;
  fs?: {
    readText(path: string): Promise<string>;
    writeText(path: string, data: string): Promise<void>;
    /** Names in a directory. */
    list(path: string): Promise<string[]>;
    /** Deletes a file. */
    remove(path: string): Promise<void>;
  };
  blob?: BlobApi;
  /** Streams: opens a new wave. Resolves when the wave is admitted. */
  emit?(outputs: Record<string, Json | Blob>): Promise<void>;
  /** `suspends: true` nodes only. Never resolves in-process; the run resumes later. */
  suspend?(request: SuspendRequest): Promise<never>;
  progress?(info: { fraction?: number; message?: string }): void;
  preview?(blob: Blob): void;
  cap<K extends keyof Capabilities>(name: K): Capabilities[K];
}
