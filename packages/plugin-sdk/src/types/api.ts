// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import type { ExecutionProgress, PluginHooks, SafeSettings, ThemeInfo, WritableSettings } from './hooks.js';
import type { PluginManifest } from './manifest.js';
import type { AssistantToolDefinition, NodeDefinition, NodePatch } from './nodes.js';
import type { Cleanup } from './shapes.js';
import type { ButtonItem, ItemDisplay, ItemSlot, MenuItem, ViewConfig } from './ui.js';
/** How a toast notification looks: `info`, `success`, `error`, or `warning`. */
export type ToastType = 'info' | 'success' | 'error' | 'warning';

/**
 * What `register(api)` receives. Your code runs in an isolated frame, so every call crosses to the host and
 * returns a promise. Functions you pass (handlers, `run`) are called back by the host.
 */
export interface PluginAPI {
  hooks: PluginHooks;
  ui: {
    addToolbarItem(item: ButtonItem, order?: number): Promise<Cleanup>;
    addNavbarItem(item: ButtonItem, order?: number): Promise<Cleanup>;
    addStatusBarItem(item: ButtonItem, order?: number): Promise<Cleanup>;
    addContextMenuItem(target: 'node' | 'edge' | 'canvas', item: MenuItem): Promise<Cleanup>;
    /** Change the label, icon, badge or tooltip of an item you added. */
    updateItem(slot: ItemSlot, id: string, patch: Partial<Omit<ItemDisplay, 'id'>>): Promise<void>;
    registerView(config: ViewConfig): Promise<Cleanup>;
    /** Resolves false when the view's tab is not on screen. */
    postToView(id: string, data: unknown): Promise<boolean>;
    /** Open a tab of a view registered with `target: 'tab'`. Resolves false when refused (too many open, or opened too fast). */
    openTab(viewId: string, options?: { title?: string; state?: unknown }): Promise<boolean>;
    /** Close the tabs of that view. */
    closeTab(viewId: string): Promise<void>;
  };
  engine: {
    /** Run progress, at most every 100 ms (the latest state always arrives). Needs the `engine` capability; up to 4 at a time. */
    subscribe(listener: (progress: ExecutionProgress) => void): Promise<Cleanup>;
  };
  nodes: {
    define(definition: NodeDefinition): Promise<Cleanup>;
    patch(typeKey: string, patch: NodePatch): Promise<void>;
    unpatch(typeKey: string): Promise<void>;
  };
  commands: {
    register(
      name: string,
      handler: (...args: string[]) => void | Promise<void>,
      description?: string,
    ): Promise<Cleanup>;
  };
  settings: {
    get(): Promise<SafeSettings>;
    update(partial: WritableSettings): Promise<void>;
    subscribe(listener: (settings: SafeSettings) => void): Promise<Cleanup>;
  };
  /** Offer tools to the AI assistant. Each tool is off until the user turns it on for the built-in assistant or for outside agents. */
  assistant: {
    registerTool(tool: AssistantToolDefinition): Promise<Cleanup>;
  };
  /** Values of the options your manifest declares under `settings`. Only your own values are reachable. */
  options: {
    /** Every option, with defaults filled in. */
    get(): Promise<Record<string, string | number | boolean>>;
    /** Change one option; the value must fit its declared type and limits. Up to 10 calls per second. */
    set(key: string, value: string | number | boolean): Promise<void>;
    /** Called when the user edits the form or `set` changes a value (at most every 100 ms). Shares the 4-subscription cap. */
    subscribe(listener: (values: Record<string, string | number | boolean>) => void): Promise<Cleanup>;
  };
  theme: {
    get(): Promise<ThemeInfo>;
    subscribe(listener: (t: ThemeInfo) => void): Promise<Cleanup>;
  };
  hotkeys: {
    register(action: string, defaultKey: string, handler: () => void | Promise<void>): Promise<Cleanup>;
  };
  /** Files under your plugin's private data directory. Up to 1 MiB per write, 8 MiB per session. */
  fs: {
    readFile(path: string): Promise<string>;
    writeFile(path: string, content: string): Promise<void>;
    readdir(path: string): Promise<string[]>;
    exists(path: string): Promise<boolean>;
    /** Delete a file or folder in your data directory. Your data directory holds up to 20 MiB and 500 files. */
    remove(path: string): Promise<void>;
  };
  events: {
    emit(event: string, data?: unknown): Promise<void>;
    on(event: string, handler: (data: unknown) => void): Promise<Cleanup>;
  };
  clipboard: {
    read(): Promise<string>;
    write(text: string): Promise<void>;
  };
  credentials: {
    list(): Promise<Array<{ id: string; name: string; type: string }>>;
  };
  canvas: {
    getViewport(): Promise<CanvasViewport>;
    getNodes(): Promise<CanvasNode[]>;
    getEdges(): Promise<CanvasEdge[]>;
    getSelection(): Promise<{ nodes: string[]; edges: string[] }>;
    /** Move the camera. Zoom is clamped to 0.05-8. Returns false when no canvas is showing or the app is not focused; at most 10 moves per second. */
    setViewport(viewport: CanvasViewport): Promise<boolean>;
    /** Center and zoom on one node. False when the node does not exist or no canvas is showing. */
    focusNode(id: string): Promise<boolean>;
    /** Fit the camera to the given nodes, or to the whole flow when no ids are given. */
    fitView(ids?: string[]): Promise<boolean>;
    /** Called when the selection changes, at most every 100 ms (the latest always arrives). Counts toward 4 subscriptions with `engine.subscribe`. */
    onSelectionChange(listener: (selection: { nodes: string[]; edges: string[] }) => void): Promise<Cleanup>;
    /** Called when the camera moves or zooms, at most every 100 ms. Also fires when the active canvas changes. */
    onViewportChange(listener: (viewport: CanvasViewport) => void): Promise<Cleanup>;
    /** Called when the number of nodes changes (added or removed; not on moves), at most every 100 ms. Also fires when the active canvas changes. */
    onNodesChange(listener: (info: { count: number }) => void): Promise<Cleanup>;
  };
  /** Who is in the room the user is viewing. Presence only; never the room key, link, invite token or document. */
  rooms: {
    /** `null` when no room is showing. */
    getStatus(): Promise<RoomStatus | null>;
    /** People connected now, at most 25. Ids are random handles for this page load. */
    getPeers(): Promise<RoomPeer[]>;
    /** Called when the room status changes, at most every 100 ms. Delivers `null` when the room goes away. Counts toward 4 subscriptions. */
    onStatusChange(listener: (status: RoomStatus | null) => void): Promise<Cleanup>;
    /** Called when people join, leave or change selection, at most every 250 ms (the latest always arrives). Counts toward 4 subscriptions. */
    onPeersChange(listener: (peers: RoomPeer[]) => void): Promise<Cleanup>;
  };
  notifications: {
    toast(message: string, type?: ToastType): Promise<void>;
  };
}

/** State of the room the user is viewing. */
export interface RoomStatus {
  inRoom: true;
  /** The user's own role in the room. */
  role: 'owner' | 'editor' | 'viewer' | null;
  state: 'connecting' | 'live' | 'reconnecting' | 'closed';
  /** Why the link is closed, when it is. */
  reason?: string;
  peerCount: number;
}

/** A person connected to the room. `name` is clipped to 40 characters; `id` is a random handle, not a user id. */
export interface RoomPeer {
  id: string;
  name: string;
  color: string;
  selectedNodes: string[];
}

/** Camera of the canvas: translation in screen pixels and zoom factor. */
export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

/** A node as a plugin sees it: no field values, no outputs. `label` is clipped to 80 characters; in a flow the user has not trusted it is the type key. */
export interface CanvasNode {
  id: string;
  type: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  selected: boolean;
}

/** An edge of the canvas as a plugin reads it: its id and the ids of its two nodes. */
export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
}

/**
 * What a plugin's code must export: the manifest, a `register` function that receives the API, and an optional
 * `dispose`.
 */
export interface PluginModule {
  manifest: PluginManifest;
  register: (api: PluginAPI) => void | Promise<void>;
  dispose?: () => void | Promise<void>;
}

/**
 * Every method a plugin can call, as the host names it. `hooks.<name>.tap` and `.untap` exist for each name in
 * `PLUGIN_HOOK_NAMES`. The host's test checks this list against what it actually serves.
 */
export const PLUGIN_API_METHODS = [
  'commands.register',
  'events.emit',
  'events.on',
  'notifications.toast',
  'ui.addToolbarItem',
  'ui.addNavbarItem',
  'ui.addStatusBarItem',
  'ui.addContextMenuItem',
  'ui.registerView',
  'ui.postToView',
  'ui.openTab',
  'ui.closeTab',
  'ui.updateItem',
  'engine.subscribe',
  'nodes.define',
  'nodes.patch',
  'nodes.unpatch',
  'theme.get',
  'theme.subscribe',
  'assistant.registerTool',
  'options.get',
  'options.set',
  'options.subscribe',
  'settings.get',
  'settings.update',
  'settings.subscribe',
  'fs.readFile',
  'fs.readdir',
  'fs.exists',
  'fs.remove',
  'fs.writeFile',
  'hotkeys.register',
  'clipboard.read',
  'clipboard.write',
  'credentials.list',
  'canvas.getViewport',
  'canvas.getNodes',
  'canvas.getEdges',
  'canvas.getSelection',
  'canvas.setViewport',
  'canvas.focusNode',
  'canvas.fitView',
  'canvas.onSelectionChange',
  'canvas.onViewportChange',
  'rooms.getStatus',
  'rooms.getPeers',
  'rooms.onStatusChange',
  'rooms.onPeersChange',
  'canvas.onNodesChange',
] as const;

/** One option in `manifest.settings`. Labels and descriptions are plain text; there is no secret type. */
export type PluginSettingField = {
  /** Letters, digits, hyphens and underscores, up to 32. */
  key: string;
  label: string;
  description?: string;
} & (
  | { type: 'boolean'; default: boolean }
  | { type: 'string'; default: string; maxLength?: number; placeholder?: string }
  | { type: 'number'; default: number; min?: number; max?: number; step?: number }
  | { type: 'select'; default: string; options: Array<{ value: string; label: string }> }
  | { type: 'color'; default: string }
);
