// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import type { ExecutionStateSnapshot, FlowSnapshot } from './shapes.js';
/**
 * The hooks a plugin can tap, each with `tap(name, fn)` and `untap(name)`. The names are listed in
 * `PLUGIN_HOOK_NAMES`.
 */
export interface PluginHooks {
  /** A run starts. */
  beforeFlowExecute: HookTap<(flow: FlowSnapshot) => void | Promise<void>>;
  /** A run ends. */
  afterFlowExecute: HookTap<(state: ExecutionStateSnapshot) => void | Promise<void>>;
  /** Return a message to block the run; return nothing to allow it. Waits up to 2 s. */
  onFlowValidate: HookTap<(flow: FlowSnapshot) => string | void | Promise<string | void>>;
  /**
   * Just before a node runs; may return `{ inputs }` to replace its inputs. Waits up to 250 ms for every node,
   * so the manifest must list `'beforeNodeExecute'` under `hooks`.
   */
  beforeNodeExecute: HookTap<
    (ctx: {
      nodeId: string;
      inputs: Record<string, unknown>;
    }) => { inputs?: Record<string, unknown> } | void | Promise<{ inputs?: Record<string, unknown> } | void>
  >;
  /** After a node ran. Observe only. */
  afterNodeExecute: HookTap<(ctx: { nodeId: string; outputs: Record<string, unknown> }) => void | Promise<void>>;
  /** The settings you may read changed. Receives only those settings. */
  onSettingsChange: HookTap<(settings: SafeSettings) => void | Promise<void>>;
  onThemeChange: HookTap<(theme: ThemeInfo) => void | Promise<void>>;
}

/**
 * Registers and removes a handler for one hook. Both calls are asynchronous because the plugin runs in an isolated
 * frame.
 */
export interface HookTap<Fn> {
  tap(name: string, fn: Fn): Promise<void>;
  untap(name: string): Promise<void>;
}

/** Progress of a run. Node outputs are never included; errors are clipped to 500 characters. */
export interface ExecutionProgress {
  status: 'idle' | 'running' | 'paused' | 'finished' | 'stopped';
  /** Ids of nodes running now. */
  activeNodes: string[];
  /** Ids of nodes that have produced output so far. */
  completedNodes: string[];
  error?: string;
  nodeErrors?: Record<string, string>;
  warnings?: string[];
}

/** The host's current theme name and mode. */
export interface ThemeInfo {
  theme: string;
  mode: string;
}

/** The settings a plugin can read. Secrets, tokens and account ids are never included. */
export interface SafeSettings {
  backgroundVariant?: string;
  backgroundGap?: number;
  snapToGrid?: boolean;
  snapGrid?: unknown;
  zoomOnScroll?: boolean;
  panOnScroll?: boolean;
  showMinimap?: boolean;
  animateEdges?: boolean;
  colorMode?: string;
  minZoom?: number;
  maxZoom?: number;
  constrainCanvas?: boolean;
  inspectorSide?: string;
  hapticFeedback?: boolean;
}

/** The settings a plugin can change, with the values the host accepts. */
export interface WritableSettings {
  snapToGrid?: boolean;
  zoomOnScroll?: boolean;
  panOnScroll?: boolean;
  showMinimap?: boolean;
  animateEdges?: boolean;
  constrainCanvas?: boolean;
  hapticFeedback?: boolean;
  /** 4 to 200. */
  backgroundGap?: number;
  colorMode?: 'light' | 'dark' | 'system';
  inspectorSide?: 'left' | 'right';
  backgroundVariant?: 'dots' | 'lines' | 'cross' | 'none';
}

// UI: plugins describe what to draw; the host draws it

/** The names of the hooks a plugin can tap. */
export const PLUGIN_HOOK_NAMES = [
  'beforeFlowExecute',
  'afterFlowExecute',
  'onFlowValidate',
  'beforeNodeExecute',
  'afterNodeExecute',
  'onSettingsChange',
  'onThemeChange',
] as const;
