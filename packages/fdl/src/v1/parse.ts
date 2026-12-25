// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import {
  type EdgeKind,
  FLOW_FORMAT,
  type Flow,
  type FlowEdge,
  type FlowNode,
  type FlowTrigger,
  type JsonValue,
} from '@initfinity/flow-schema';
import { LineIndex, Reporter, scanFields, splitStatements, unescapeQuoted } from '../scan.js';
import type { Diagnostic } from '../types.js';

/**
 * FDL major version that carries `initfinity.flow/1` documents.
 * @internal
 */
export const FDL_FLOW_VERSION = 1;

/** Options for the FDL 1 parser, such as strict mode and a size limit. */
export interface FlowParseOptions {
  /** Promote every warning to an error (CLI, CI). */
  strict?: boolean;
  maxChars?: number;
}

/** Comments kept so `format` can rewrite a file without losing them. */
export interface FlowDocMeta {
  headerComments: string[];
  nodeComments: Map<string, string[]>;
  edgeComments: Map<string, string[]>;
  trailingComments: string[];
}

/** The result of parsing FDL 1 text: the flow, the diagnostics, and whether it parsed without errors. */
export interface FlowParseResult {
  flow: Flow;
  diagnostics: Diagnostic[];
  ok: boolean;
  /** The `#fdl` major version found (1 when the line is missing). */
  version: number;
  meta: FlowDocMeta;
}

const ID = '[A-Za-z0-9_-]+';
const TYPE = '[A-Za-z0-9_.-]+';
const NODE_RE = new RegExp(`^(${ID})\\((${TYPE})(?:@(\\d+))?\\)([\\s\\S]*)$`);
// `$input` and `$output` are not nodes: they are the values a flow takes and the ones it returns.
const EDGE_RE = new RegExp(
  `^((?:\\$input|${ID})\\.[A-Za-z0-9_.-]+?)\\s*(?:-(loop|error)->|->)\\s*((?:\\$output|${ID})\\.[A-Za-z0-9_.-]+)$`,
);
const FLOW_RE = /^flow\s+"((?:[^"\\]|\\[\s\S])*)"([\s\S]*)$/;
const BLOCK_RE = /^(retry|limits|layout)\s+`([\s\S]*)`$/;
const MODULE_RE = /^module\s+(\S+)([\s\S]*)$/;
const TRIGGER_RE = new RegExp(`^trigger\\s+(${ID})([\\s\\S]*)$`);
const DECL_RE = /^(input|output|mcp)\s+([\s\S]*)$/;
const FORBIDDEN = new Set(['__proto__']);
const TRIGGER_KINDS = new Set(['manual', 'cron', 'webhook', 'event']);

/**
 * A stable string key for an edge, made from its source, target, and kind (data unless stated).
 * @internal
 */
export const edgeKey = (e: FlowEdge): string => `${e.from}->${e.to}:${e.kind ?? 'data'}`;
/** The flow id derived from a flow name: lowercased, with whitespace turned into hyphens. */
export const derivedFlowId = (name: string): string => name.toLowerCase().replace(/\s+/g, '-');

const isObj = (v: unknown): v is { [k: string]: JsonValue } => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A capture group that the pattern always fills; the empty string only satisfies noUncheckedIndexedAccess. */
const g = (m: RegExpExecArray, i: number): string => m[i] ?? '';

/** Parses FDL text into an `initfinity.flow/1` flow. Never throws; always returns a best-effort flow plus diagnostics. */
export function parseFlowFdl(source: string, options: FlowParseOptions = {}): FlowParseResult {
  const text = source.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const reporter = new Reporter(new LineIndex(text));
  const meta: FlowDocMeta = {
    headerComments: [],
    nodeComments: new Map(),
    edgeComments: new Map(),
    trailingComments: [],
  };
  const flow: Flow = { format: FLOW_FORMAT, id: 'untitled-flow', name: 'Untitled Flow', nodes: [], edges: [] };
  const finish = (version: number): FlowParseResult => {
    let diagnostics = reporter.diagnostics;
    if (options.strict)
      diagnostics = diagnostics.map((d) => (d.severity === 'warning' ? { ...d, severity: 'error' as const } : d));
    return { flow, diagnostics, ok: !diagnostics.some((d) => d.severity === 'error'), version, meta };
  };

  const maxChars = options.maxChars ?? 4 * 1024 * 1024;
  if (text.length > maxChars) {
    reporter.error('limit-exceeded', `File is larger than the ${maxChars} character limit`, 0);
    return finish(FDL_FLOW_VERSION);
  }

  const vm = /^((?:[ \t]*\n)*[ \t]*)#fdl[ \t]+(\S+)/.exec(text);
  let version = FDL_FLOW_VERSION;
  const versionAt = vm ? g(vm, 1).length : -1;
  if (vm) {
    version = /^\d+$/.test(g(vm, 2)) ? Number(g(vm, 2)) : -1;
    if (version === 0) {
      reporter.error(
        'legacy-version',
        'Unsupported FDL version. If it came from the Initfinity web app, open it there and save it again.',
        g(vm, 0).length - g(vm, 2).length,
        1,
      );
      return finish(0);
    }
    if (version !== FDL_FLOW_VERSION) {
      reporter.error(
        'unsupported-version',
        `File uses FDL version ${g(vm, 2)}; this reader supports version ${FDL_FLOW_VERSION}`,
        g(vm, 0).length - g(vm, 2).length,
        g(vm, 2).length,
      );
      return finish(version);
    }
  } else reporter.warn('missing-version', 'No "#fdl 1" line; reading as version 1', 0);

  const block = (raw: string, what: string, at: number, len: number): { [k: string]: JsonValue } | undefined => {
    try {
      const v = JSON.parse(raw);
      if (isObj(v)) return v;
    } catch {
      /* fall through */
    }
    reporter.warn('invalid-json', `${what} must be a JSON object`, at, len);
    return undefined;
  };

  const nodeIds = new Set<string>();
  const seenEdges = new Set<string>();
  const edgeAt: Array<[string, string, number]> = [];
  let pending: string[] = [];
  let named = false;

  for (const raw of splitStatements(text)) {
    const lead = raw.text.length - raw.text.trimStart().length;
    const line = raw.text.trim();
    const at = raw.offset + lead;
    if (!line) continue;
    if (line.startsWith('#')) {
      if (at !== versionAt) pending.push(line);
      continue;
    }

    const fm = FLOW_RE.exec(line);
    if (fm || /^flow\s/.test(line)) {
      if (!fm) {
        reporter.warn('invalid-header', 'Flow header must be flow "Name"', at, line.length);
        continue;
      }
      if (named) {
        reporter.warn('duplicate-header', 'More than one flow header; the first one wins', at, line.length);
        continue;
      }
      named = true;
      flow.name = unescapeQuoted(g(fm, 1));
      flow.id = derivedFlowId(flow.name);
      for (const f of scanFields(g(fm, 2), at + line.length - g(fm, 2).length, reporter)) {
        if (f.key === 'id' && typeof f.value === 'string') flow.id = f.value;
        else if (f.key === 'version' && typeof f.value === 'string') flow.version = f.value;
        else if (f.key === 'description' && typeof f.value === 'string') flow.description = f.value;
        else if (f.key === 'tool' && typeof f.value === 'boolean') flow.tool = f.value;
        else reporter.warn('unknown-header-field', `Unknown flow header field "${f.key}"`, at);
      }
      meta.headerComments.push(...pending);
      pending = [];
      continue;
    }

    const bm = BLOCK_RE.exec(line);
    if (bm) {
      const v = block(g(bm, 2), g(bm, 1), at, line.length);
      if (v) Object.assign(flow, { [g(bm, 1)]: v });
      continue;
    }

    const dm = DECL_RE.exec(line);
    if (dm) {
      const fields = scanFields(g(dm, 2), at + line.length - g(dm, 2).length, reporter);
      const target =
        g(dm, 1) === 'input'
          ? (flow.inputs ??= {})
          : g(dm, 1) === 'output'
            ? (flow.outputs ??= {})
            : (flow.mcpServers ??= {});
      for (const f of fields) {
        if (FORBIDDEN.has(f.key)) {
          reporter.warn('forbidden-key', `Name "${f.key}" is not allowed`, at);
          continue;
        }
        if (g(dm, 1) !== 'mcp' ? typeof f.value === 'boolean' || isObj(f.value) : isObj(f.value))
          (target as Record<string, unknown>)[f.key] = f.value;
        else
          reporter.warn(
            'invalid-json',
            `${g(dm, 1)} ${f.key} needs a JSON ${g(dm, 1) === 'mcp' ? 'object' : 'schema'} in backticks`,
            at,
            line.length,
          );
      }
      continue;
    }

    const mm = MODULE_RE.exec(line);
    if (mm) {
      const type = g(mm, 1);
      const rest = g(mm, 2);
      let manifest: { [k: string]: JsonValue } | undefined;
      let code: string | undefined;
      for (const f of scanFields(rest, at + line.length - rest.length, reporter)) {
        if (f.key === 'manifest' && isObj(f.value)) manifest = f.value;
        else if (f.key === 'code' && typeof f.value === 'string') code = f.value;
        else reporter.warn('unknown-module-field', `Unknown or malformed module field "${f.key}"`, at);
      }
      if (FORBIDDEN.has(type)) reporter.warn('forbidden-key', `Name "${type}" is not allowed`, at);
      else if (manifest && code !== undefined) (flow.modules ??= {})[type] = { manifest, code };
      else reporter.warn('invalid-module', `module ${type} needs manifest=\`{...}\` and code="..."`, at, line.length);
      continue;
    }

    const tm = TRIGGER_RE.exec(line);
    if (tm) {
      const t: FlowTrigger = { id: g(tm, 1), kind: 'manual', config: {} };
      for (const f of scanFields(g(tm, 2), at + line.length - g(tm, 2).length, reporter)) {
        if (f.key === 'kind' && typeof f.value === 'string' && TRIGGER_KINDS.has(f.value))
          t.kind = f.value as FlowTrigger['kind'];
        else if (f.key === 'kind')
          reporter.warn('invalid-trigger-kind', `Trigger kind must be one of ${[...TRIGGER_KINDS].join(', ')}`, at);
        else if (f.key === 'config' && isObj(f.value)) t.config = f.value;
        else if (f.key === 'input' && isObj(f.value)) t.input = f.value as { [k: string]: string };
        else if (f.key === 'idempotency' && isObj(f.value)) t.idempotency = f.value as FlowTrigger['idempotency'];
        else if (f.key === 'concurrency' && isObj(f.value)) t.concurrency = f.value as FlowTrigger['concurrency'];
        else reporter.warn('unknown-trigger-field', `Unknown or malformed trigger field "${f.key}"`, at);
      }
      (flow.triggers ??= []).push(t);
      continue;
    }

    const nm = NODE_RE.exec(line);
    if (nm) {
      const id = g(nm, 1);
      const type = g(nm, 2);
      const ver = nm[3];
      const rest = g(nm, 4);
      const node: FlowNode = { id, type, version: ver ? Number(ver) : 1, config: {} };
      const restAt = at + line.length - rest.length;
      const seen = new Set<string>();
      for (const f of scanFields(rest.trim(), restAt + (rest.length - rest.trimStart().length), reporter)) {
        const k = f.key;
        if (k.startsWith('$')) {
          const v = f.value;
          if (k === '$config' && isObj(v)) Object.assign(node.config, v);
          else if (k === '$needs' && isObj(v)) node.needs = v as FlowNode['needs'];
          else if (k === '$retry' && isObj(v)) node.retry = f.value as FlowNode['retry'];
          else if (k === '$cache' && (typeof v === 'boolean' || isObj(v))) node.cache = v as FlowNode['cache'];
          else if (k === '$timeout' && typeof v === 'number') node.timeoutMs = v;
          else if (k === '$sanitize' && typeof v === 'boolean') node.sanitize = v;
          else if (k === '$executor' && typeof v === 'string') node.executor = v;
          else reporter.warn('unknown-reserved-key', `Unknown or malformed reserved key "${k}"`, at, line.length);
          continue;
        }
        if (FORBIDDEN.has(k)) {
          reporter.warn('forbidden-key', `Field name "${k}" is not allowed`, at);
          continue;
        }
        if (seen.has(k))
          reporter.warn('duplicate-field', `Field "${k}" is set twice on ${id}; the last value wins`, at);
        seen.add(k);
        node.config[k] = f.value as JsonValue;
      }
      if (nodeIds.has(id)) reporter.warn('duplicate-node-id', `Node id "${id}" is used more than once`, at, id.length);
      nodeIds.add(id);
      if (pending.length && !meta.nodeComments.has(id)) meta.nodeComments.set(id, pending);
      pending = [];
      flow.nodes.push(node);
      continue;
    }

    const em = EDGE_RE.exec(line);
    if (em) {
      const edge: FlowEdge = { from: g(em, 1), to: g(em, 3), ...(em[2] ? { kind: em[2] as EdgeKind } : {}) };
      const key = edgeKey(edge);
      if (seenEdges.has(key)) reporter.warn('duplicate-edge', `Duplicate edge ${key}`, at, line.length);
      seenEdges.add(key);
      if (pending.length && !meta.edgeComments.has(key)) meta.edgeComments.set(key, pending);
      pending = [];
      flow.edges.push(edge);
      edgeAt.push([g(em, 1), g(em, 3), at]);
      continue;
    }

    reporter.warn(
      'unknown-statement',
      `Cannot read this line: ${line.length > 60 ? `${line.slice(0, 57)}...` : line}`,
      at,
      line.length,
    );
  }

  meta.trailingComments = pending;
  for (const [from, to, at] of edgeAt) {
    for (const end of [from, to]) {
      const node = end.slice(0, end.indexOf('.'));
      if (!node.startsWith('$') && !nodeIds.has(node))
        reporter.warn('edge-missing-node', `Edge refers to unknown node "${node}"`, at);
    }
  }
  if (!named) reporter.warn('missing-flow-header', 'No flow "Name" header; using "Untitled Flow"', 0);
  return finish(version);
}
