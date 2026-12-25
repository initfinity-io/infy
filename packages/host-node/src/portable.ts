// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
// The parts of the host that run anywhere (Node, browsers, workers): nothing here imports `node:*`.
// Hosts for other places build on this entry.

/**
 * The parts of the host that run anywhere: Node, browsers, and workers.
 * @packageDocumentation
 * @module @initfinity/host-node/core
 */

export { base64ToBytes, bytesToBase64, bytesToHex, hexToBytes } from './bytes.js';
export { memoryCache } from './cache.js';
export { systemClock } from './clock.js';
export {
  createHost,
  type HostCoreOptions,
  type NodeHost,
  type NodeImpl,
  type RunFlowOptions,
  runFlow,
} from './core.js';
export type { LlmMessage, LlmProvider, LlmRequest, LlmResult, LlmTool, LlmToolCall } from './llm.js';
export {
  type McpClient,
  McpError,
  type McpOptions,
  type McpResult,
  type McpServerSpec,
  type McpTool,
  pinnedDeclaration,
  pinTools,
  schemaHash,
} from './mcp.js';
export {
  type HostCall,
  hostCallFor,
  type QuickJsJob,
  type QuickJsOptions,
  runQuickJs,
  runQuickJsCore,
} from './quickjs.js';
export {
  pollJob,
  type RemoteAdapter,
  RemoteError,
  type RemoteOptions,
  type RemoteRequest,
  type RemoteStatus,
} from './remote.js';
export type { RunStore } from './store.js';
export {
  type MissingRows,
  type NewColumns,
  type SqlCell,
  type SqlParam,
  type TableAppendRequest,
  type TableAppendResult,
  type TableCapability,
  type TableCondition,
  type TableDb,
  type TableDriver,
  type TableFindRequest,
  type TableFindResult,
  type TableRow,
  type TableTarget,
  type TableUpsertRequest,
  type TableUpsertResult,
  tableOperations,
} from './table.js';
