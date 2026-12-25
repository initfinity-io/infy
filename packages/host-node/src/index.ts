// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC

/**
 * The Node host for flow/1 and the pieces it is built from.
 * @packageDocumentation
 * @module @initfinity/host-node
 */

/**
 * The package name.
 * @internal
 */
export const PACKAGE = '@initfinity/host-node';
export { fileBlobs } from './blobs.js';
export { memoryCache } from './cache.js';
export { systemClock } from './clock.js';
export { createHost, type HostCoreOptions } from './core.js';
export { envCredentials } from './credentials.js';
export {
  createNodeHost,
  type NodeHost,
  type NodeHostOptions,
  type NodeImpl,
  type RunFlowOptions,
  runFlow,
} from './host.js';
export type { LlmMessage, LlmProvider, LlmRequest, LlmResult, LlmTool, LlmToolCall } from './llm.js';
export { type AnthropicOptions, anthropicMessages } from './llm-anthropic.js';
export { type OpenAiCompatibleOptions, openAiCompatible } from './llm-openai.js';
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
export { guardedFetch, type McpClientOptions, mcpConnector } from './mcp-client.js';
export {
  ATTR,
  type AttrValue,
  exportOtlp,
  otlpBody,
  planLookups,
  type Span,
  type SpanOptions,
  toSpans,
  traceIdOf,
} from './otel.js';
export { type QuickJsOptions, runQuickJs } from './quickjs.js';
export {
  pollJob,
  type RemoteAdapter,
  RemoteError,
  type RemoteOptions,
  type RemoteRequest,
  type RemoteStatus,
} from './remote.js';
export { comfyui, genericRest, type RestAdapterOptions } from './remote-adapters.js';
export type { SandboxOptions } from './sandbox.js';
export { type FileRunStore, fileRunStore, type RunStore } from './store.js';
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
export { nodeTables } from './table-node.js';
export { nodeTransport } from './transport.js';
