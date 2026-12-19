// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { NodeDefinition } from '@initfinity/node-api';
import { hashJson, type Registry, type ResolvedType, subflowPorts } from '@initfinity/runtime';
import {
  aesDecrypt,
  aesEncrypt,
  approve,
  arrayEdit,
  arrayFilter,
  arrayItem,
  arrayJoin,
  arrayMerge,
  ask,
  CODE_SOURCE,
  choose,
  codeNode,
  codePorts,
  compare,
  constant,
  counter,
  cryptoHash,
  cryptoUuid,
  csvParse,
  currencyRates,
  dateFormat,
  delay,
  dfCast,
  dfConcat,
  dfDerive,
  dfDescribe,
  dfFillNull,
  dfFilter,
  dfFromJson,
  dfGroupby,
  dfJoin,
  dfPivot,
  dfRename,
  dfSelect,
  dfSlice,
  dfSort,
  dfToCsv,
  dfUnique,
  dfUnpivot,
  dnsLookup,
  first,
  fsNode,
  gate,
  hmacSign,
  hmacVerify,
  http,
  ifNode,
  interval,
  json,
  jsonPath,
  jwtDecode,
  jwtSign,
  jwtVerify,
  kv,
  linkPreview,
  llm,
  llmCheck,
  llmNeeds,
  log,
  logic,
  map,
  math,
  mathExpr,
  mcpCall,
  merge,
  objectEdit,
  objectEntries,
  objectMerge,
  objectWrap,
  random,
  regexMatch,
  regexReplace,
  remoteCall,
  rss,
  stateGet,
  stateSet,
  stop,
  subflow,
  switchNode,
  switchPorts,
  template,
  textTransform,
  timeElapsed,
  timeNow,
  timeSun,
  timeZone,
  urlParse,
  validate,
  variable,
} from './nodes/index.js';

/**
 * The package name.
 * @internal
 */
export const PACKAGE = '@initfinity/nodes-std';
export {
  type ChatMessage,
  type ChatReply,
  type ChatRequest,
  chatRequestBody,
  codePorts,
  declaredPorts,
  FIXED_HOSTS,
  type LlmCapability,
  type McpCallResult,
  type McpCapability,
  type RemoteCapability,
  readChatReply,
  readPath,
  type ToolCall,
  type ToolSpec,
} from './nodes/index.js';

/** The headless standard nodes, namespaced `std.<type>`. */
export const stdNodes: NodeDefinition[] = [
  constant,
  ifNode,
  first,
  merge,
  math,
  json,
  template,
  stateGet,
  stateSet,
  http,
  approve,
  ask,
  mcpCall,
  remoteCall,
  timeNow,
  cryptoHash,
  cryptoUuid,
  llm,
  delay,
  codeNode,
  interval,
  arrayEdit,
  arrayFilter,
  arrayJoin,
  compare,
  csvParse,
  jsonPath,
  logic,
  objectEntries,
  objectMerge,
  objectWrap,
  regexMatch,
  regexReplace,
  textTransform,
  urlParse,
  rss,
  linkPreview,
  log,
  random,
  dateFormat,
  counter,
  variable,
  choose,
  hmacSign,
  hmacVerify,
  aesEncrypt,
  aesDecrypt,
  subflow,
  kv,
  fsNode,
  currencyRates,
  dnsLookup,
  timeZone,
  timeSun,
  jwtDecode,
  jwtSign,
  jwtVerify,
  validate,
  gate,
  arrayItem,
  mathExpr,
  timeElapsed,
  dfCast,
  dfConcat,
  dfDerive,
  dfDescribe,
  dfFillNull,
  dfFilter,
  dfFromJson,
  dfGroupby,
  dfJoin,
  dfPivot,
  dfRename,
  dfSelect,
  dfSlice,
  dfSort,
  dfToCsv,
  dfUnique,
  dfUnpivot,
  switchNode,
  objectEdit,
  stop,
  arrayMerge,
  map,
] as NodeDefinition[];

const typeId = (d: NodeDefinition): string => `std.${d.type}`;

/** Implementations keyed by type id, ready for `createNodeHost({ nodes })`. */
export function stdImpls(): {
  [type: string]: { executor: 'inline'; def: NodeDefinition } | { executor: 'quickjs'; code: string };
} {
  return Object.fromEntries(
    stdNodes.map((d) => [
      typeId(d),
      d === (codeNode as NodeDefinition)
        ? { executor: 'quickjs' as const, code: CODE_SOURCE }
        : { executor: 'inline' as const, def: { ...d, type: typeId(d) } },
    ]),
  );
}

/** Registry over the std nodes for `compile`. Type hashes cover the manifest. */
export function stdRegistry(): Registry {
  const byType = new Map<string, ResolvedType>();
  for (const d of stdNodes) {
    const { run: _run, ...manifest } = { ...d, type: typeId(d) };
    const sandboxed = d === (codeNode as NodeDefinition);
    const isSubflow = d === (subflow as NodeDefinition);
    const isMap = d === (map as NodeDefinition);
    // Migrations are functions, which a hash cannot cover; the version they upgrade to stands in for them.
    const { migrate: _migrate, ...hashable } = manifest;
    byType.set(typeId(d), {
      manifest,
      hash: hashJson((sandboxed ? { manifest: hashable, code: CODE_SOURCE } : hashable) as never),
      executor: sandboxed ? 'quickjs' : 'inline',
      ...(sandboxed ? { ports: codePorts as never } : {}),
      ...(isSubflow ? { subflow: true, ports: subflowPorts as never } : {}),
      ...(isMap ? { subflow: true, map: true } : {}),
      ...(d === (switchNode as NodeDefinition) ? { ports: switchPorts as never } : {}),
      ...(d === (llm as NodeDefinition)
        ? { check: llmCheck as never, needsFor: llmNeeds as never, effects: ['http', 'llm'] }
        : {}),
    });
  }
  return { resolve: (t) => byType.get(t), keys: () => [...byType.keys()] };
}
export { type NodeLook, stdLooks } from './looks.js';
