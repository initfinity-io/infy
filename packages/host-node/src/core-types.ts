// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Needs, NodeDefinition } from '@initfinity/node-api';
import type {
  BlobStore,
  CacheStore,
  Clock,
  CredentialStore,
  EgressTransport,
  Host,
  HostInfo,
  Invocation,
  Outcome,
  Permissions,
  Plan,
} from '@initfinity/runtime';
import type { LlmProvider } from './llm.js';
import type { McpOptions } from './mcp.js';
import type { QuickJsOptions } from './quickjs.js';
import type { RemoteOptions } from './remote.js';
import type { TableDriver } from './table-types.js';

/** How a node type runs: signed first-party code inline, everything else in QuickJS. */
export type NodeImpl =
  | { executor: 'inline'; def: NodeDefinition }
  | {
      executor: 'quickjs';
      code: string;
      needs?: readonly Needs[];
      limits?: Pick<QuickJsOptions, 'memoryBytes' | 'stackBytes' | 'deadlineMs'>;
    };

/**
 * Everything `createHost` needs: the node implementations, permissions, and credential store, plus the transport,
 * cache, capability providers, and other host services.
 */
export interface HostCoreOptions {
  /** Implementation per node type id. */
  nodes: { [type: string]: NodeImpl };
  permissions: Permissions;
  credentials?: CredentialStore;
  blobs?: BlobStore;
  transport: EgressTransport;
  /** Result cache for nodes that opt in. */
  cache?: CacheStore;
  /** Local development only: lets declared hosts resolve to loopback and private ranges. */
  allowPrivate?: boolean;
  /** Host capability providers behind `ctx.cap(name)`; each name must also be in `permissions.caps`. */
  caps?: { [name: string]: unknown };
  /** MCP client factory and pins behind the `mcp` capability. */
  mcp?: McpOptions;
  /** Remote compute adapters behind the `remote` capability. */
  remote?: RemoteOptions;
  /** The model provider behind the `llm` capability (BYO key lives in the provider). Calls are recorded, so replay never reaches the provider. */
  llm?: LlmProvider;
  /** Time source; default is the wall clock. */
  clock?: Clock;
  /** `ctx.fs` for nodes that declare `fs`; each path is checked against `permissions.fs` first. Absent means no file access. */
  fs?: {
    readText(path: string): Promise<string>;
    writeText(path: string, data: string): Promise<void>;
    list?(path: string): Promise<string[]>;
    remove?(path: string): Promise<void>;
  };
  /** SQLite files for the table nodes, behind the `table` capability. Each path is checked against `permissions.fs` first. Absent means no tables. */
  tables?: TableDriver;
  /** Where untrusted code runs, made once per bound host: an isolated worker. Absent runs QuickJS on the calling thread. */
  sandbox?: () => { run(inv: Invocation, code: string, o: QuickJsOptions): Promise<Outcome>; dispose(): void };
}

/** A host ready to run flows: the `Host` itself, its `HostInfo`, `forPlan` to bind it to one plan, and `dispose`. */
export interface NodeHost {
  host: Host;
  info: HostInfo;
  /**
   * A host bound to one plan, so nodes can reach its `mcpServers`. `runFlow` uses it. `revealed` collects the
   * values of credentials nodes read with `ctx.reveal`; pass it as the run's `secrets` so they are removed from
   * the trace and prompts.
   */
  forPlan(plan: Plan, runId?: string, revealed?: string[]): Host & { dispose(): void };
  /** Ends the sandbox of `host`. */
  dispose(): void;
}
