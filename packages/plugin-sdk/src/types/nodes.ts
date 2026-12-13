// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import type { NodeDisplay, NodeFieldDefinition, NodePortDefinition } from './shapes.js';
/** Display, fields, keywords and example of an existing node, which a plugin may change. Needs `engine`. */
export interface NodePatch {
  display?: Partial<NodeDisplay>;
  fields?: NodeFieldDefinition[];
  keywords?: string[];
  example?: Record<string, unknown>;
}

/**
 * What a plugin node's run function receives besides its inputs: the node id and type, and functions to emit, set
 * body values, and react to cancel.
 */
export interface NodeRunContext {
  nodeId: string;
  typeKey: string;
  /** Present on stream nodes: send outputs downstream while the node keeps running (up to 1000 times per run). */
  emit?: (outputs: Record<string, unknown>) => Promise<void>;
  /** Set live values for the body's `{body.key}` bindings: strings, numbers, booleans or arrays of numbers (up to 8 KiB, merged, shown at most 5 times per second). Cleared when the node runs again. */
  setBody: (values: Record<string, string | number | boolean | number[]>) => Promise<void>;
  /** Register a function to call when the flow stops. Cancellation is cooperative: finish promptly. */
  onCancel: (fn: () => void) => void;
}

/** A tone for a body widget. */
export type NodeBodyTone = 'normal' | 'muted' | 'warn' | 'error';

/**
 * What a node shows under its fields, as data. Text may contain `{field.key}` (a declared field),
 * `{output.port}` (the last value on a declared output port) and `{status}` (`idle`, `running` or `done`).
 * No code and no HTML; the host draws it.
 */
export type NodeBodyWidget =
  | { type: 'text'; value: string; tone?: NodeBodyTone }
  | { type: 'badge'; value: string; tone?: NodeBodyTone }
  /** `value` resolves to a number from 0 to 1. */
  | { type: 'progress'; value: string }
  /** `src` is one binding like `{body.thumb}` that resolves to a `data:image/png`, `jpeg` or `webp` URI up to 256 KiB. */
  | { type: 'image'; src: string }
  /** `values` is one binding like `{body.history}` that resolves to an array of up to 64 numbers. */
  | { type: 'sparkline'; values: string }
  | { type: 'kv'; rows: Array<{ label: string; value: string }> };

/** A parameter of an assistant tool. */
export interface AssistantToolParam {
  type: 'string' | 'number' | 'boolean';
  /** Up to 120 characters; the model reads it. */
  description?: string;
  /** Allowed values (string parameters only, up to 20). */
  enum?: string[];
}

/** A tool you offer to the AI assistant. Needs `assistant`. */
export interface AssistantToolDefinition {
  /** Lowercase letters, digits and underscores (3 to 41 characters). The model sees it as `<your_plugin>__<name>`. */
  name: string;
  /** Up to 300 characters of plain text. The model reads it. */
  description: string;
  /** Up to 8 flat parameters. The host checks every call against it before `run` sees the arguments. */
  inputSchema?: { type: 'object'; properties: Record<string, AssistantToolParam>; required?: string[] };
  /** True when the tool changes nothing. Only read-only tools may set `confirm: 'never'`. */
  readOnly?: boolean;
  /** `'always'` (default) asks the user before each call. */
  confirm?: 'always' | 'never';
  /** Runs in your frame, up to 15 seconds. Return a string or JSON; it is clipped to 8 KiB and treated as untrusted data by the model. */
  run(args: Record<string, string | number | boolean>): unknown | Promise<unknown>;
}

/** Docs shown when a user opens the node's documentation in the Inspector. */
export interface NodeDocs {
  /** One sentence, up to 200 characters. */
  summary?: string;
  /** Markdown, up to 8,000 characters. Plain formatting, lists, code and links to http(s) pages work; HTML, images and runnable examples do not. */
  markdown?: string;
}

/** A node whose code runs in your plugin's frame. Needs `engine`. */
export interface NodeDefinition {
  /** Must start with your plugin name and a hyphen, for example `my-plugin-echo` (letters, digits, hyphens, underscores). */
  typeKey: string;
  display: NodeDisplay;
  fields?: NodeFieldDefinition[];
  ports?: NodePortDefinition[];
  keywords?: string[];
  example?: Record<string, unknown>;
  /** Docs for users of this node, shown in its documentation panel. */
  docs?: NodeDocs;
  /** Up to 12 widgets drawn under the fields. */
  body?: NodeBodyWidget[];
  /** A stream node runs until the flow stops and sends results with `ctx.emit`. */
  stream?: boolean;
  /** Milliseconds a run may take, 100 to 120000 (default 30000; none for stream nodes). */
  timeoutMs?: number;
  /** Receives the node's inputs and field values. Return the outputs, keyed by port id. */
  run(
    inputs: Record<string, unknown>,
    fields: Record<string, unknown>,
    ctx: NodeRunContext,
  ): unknown | Promise<unknown>;
}

// API
