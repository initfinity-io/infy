// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

export { DEFAULT_FLOB_LIMITS, FlobError, type FlobLimits } from './flob.js';
export type { Diagnostic, Severity } from './types.js';
// The initfinity.flow/1 text form (FDL 1) and binary form (FLOB 1).
export {
  canonicalFlowCbor,
  crc32,
  decodeFlowFlob,
  derivedFlowIdV2,
  edgeKey,
  encodeFlowFlob,
  FDL_FLOW_VERSION,
  FLOB_FLOW_HEADER_LENGTH,
  FLOB_FLOW_VERSION,
  FLOW_FDL_EXAMPLES,
  FLOW_FDL_PROMPT_SYNTAX,
  type FlowDocMeta,
  type FlowFdlExample,
  type FlowFlobInfo,
  type FlowFormatOptions,
  type FlowFormatResult,
  type FlowParseOptions,
  type FlowParseResult,
  type FlowWriteOptions,
  type FlowWriteResult,
  flowFdlExamplesForPrompt,
  formatFlowFdl,
  formatFlowValue,
  inspectFlowFlob,
  parseFlowFdl,
  serializeFlow,
  writeFlowFdl,
} from './v1/index.js';
