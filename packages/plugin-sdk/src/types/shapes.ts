// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
/** A node on the canvas, as hooks see it. */
export interface FlowNodeSnapshot {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: { typeKey: string; title?: string; description?: string; [key: string]: unknown };
}

/** An edge of a flow as hooks see it: its id, the two ends and their handles, and an optional label. */
export interface FlowEdgeSnapshot {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  label?: string;
  [key: string]: unknown;
}

/** A flow as the host hands it to hooks. A copy: changing it has no effect. */
export interface FlowSnapshot {
  id: string;
  name: string;
  nodes: FlowNodeSnapshot[];
  edges: FlowEdgeSnapshot[];
}

/** A snapshot of a run's state: node outputs, the running nodes, the status, and any errors and warnings. */
export interface ExecutionStateSnapshot {
  nodeOutputs: Record<string, Record<string, unknown>>;
  activeNodes: Set<string>;
  status: 'idle' | 'running' | 'paused' | 'finished' | 'stopped';
  error?: string;
  nodeErrors?: Record<string, string>;
  warnings?: string[];
}

/** The data type of a node configuration field. */
export type FieldType = 'string' | 'number' | 'boolean' | 'select' | 'json' | 'code' | 'color' | 'credential';

/** How a node configuration field is edited in the inspector. */
export type FieldControl =
  | 'input'
  | 'textarea'
  | 'toggle'
  | 'dropdown'
  | 'multiselect'
  | 'code'
  | 'json'
  | 'color'
  | 'credential'
  | 'emoji';

/** One configuration field of a plugin node: its key, label, type, control, and defaults. */
export interface NodeFieldDefinition {
  key: string;
  label: string;
  type: FieldType;
  control?: FieldControl;
  defaultValue?: unknown;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
  description?: string;
  validation?: { required?: boolean; min?: number; max?: number; pattern?: string };
  group?: string;
  hideFromCanvas?: boolean;
  showIf?: { field: string; value: string | string[] };
}

/** The data type of a node port. */
export type PortDataType = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'any' | 'trigger';

/** One port of a plugin node: its id, label, direction, and data type. */
export interface NodePortDefinition {
  id: string;
  label?: string;
  direction: 'input' | 'output';
  kind?: 'default' | 'trigger' | 'data';
  dataType?: PortDataType;
}

/** How a plugin node looks on the canvas: its label, description, icon, colors, size, and primary field. */
export interface NodeDisplay {
  label: string;
  description?: string;
  icon?: string;
  backgroundColor?: string;
  borderColor?: string;
  textColor?: string;
  width?: number;
  height?: number;
  minimalDisplay?: boolean;
  primaryField?: string;
}

/** Cancels or removes what a registration added. Every API call is asynchronous, so this is too. */
export type Cleanup = () => Promise<void>;

// Hooks (tapped with `api.hooks.<name>.tap(name, fn)`)
