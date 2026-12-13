// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import type { Diagnostic } from '../types.js';
import { type FlowParseOptions, type FlowParseResult, parseFlowFdl } from './parse.js';
import { type FlowWriteOptions, writeFlowFdl } from './write.js';

/** The result of formatting: the new text, whether it differs from the input, and any diagnostics. */
export interface FlowFormatResult {
  text: string;
  changed: boolean;
  diagnostics: Diagnostic[];
  /** False when the input has errors; `text` is then the input unchanged. */
  ok: boolean;
  parsed: FlowParseResult;
}

/** Options for `formatFlowFdl`: parser options, whether to drop the layout block, and the preferred field order. */
export interface FlowFormatOptions extends Pick<FlowWriteOptions, 'fieldOrder'> {
  parse?: FlowParseOptions;
  /** Drop the layout block so moves do not show up in diffs. */
  stripLayout?: boolean;
}

/** Rewrites FDL into canonical form. Comments stay attached to the node or edge that follows them. */
export function formatFlowFdl(source: string, options: FlowFormatOptions = {}): FlowFormatResult {
  const parsed = parseFlowFdl(source, options.parse);
  if (!parsed.ok) return { text: source, changed: false, diagnostics: parsed.diagnostics, ok: false, parsed };
  const flow = options.stripLayout ? { ...parsed.flow, layout: undefined } : parsed.flow;
  const w = writeFlowFdl(flow, { canonical: true, fieldOrder: options.fieldOrder, meta: parsed.meta });
  return {
    text: w.text,
    changed: w.text !== source,
    diagnostics: [...parsed.diagnostics, ...w.diagnostics],
    ok: true,
    parsed,
  };
}
