// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
/** A host icon name (for example `box`) or the markup of a small SVG (shapes only, up to 4 KiB). */
export type ItemIcon = string;

/** The fields every plugin-added item shares: an id, a label, and an optional icon, badge, and tooltip. */
export interface ItemDisplay {
  /** 1 to 64 letters, digits, dots, dashes or underscores. */
  id: string;
  /** Up to 60 characters. */
  label: string;
  icon?: ItemIcon;
  /** Up to 8 characters. */
  badge?: string;
  /** Up to 120 characters. */
  tooltip?: string;
}

/** A button a plugin adds to the interface. `onClick` runs when it is pressed. */
export interface ButtonItem extends ItemDisplay {
  onClick: () => void | Promise<void>;
}

/** A menu entry a plugin adds to the interface. `onSelect` runs when it is chosen. */
export interface MenuItem extends ItemDisplay {
  onSelect: () => void | Promise<void>;
}

/** A place a plugin can add an item: the toolbar, navbar, status bar, a node, an edge, or the canvas. */
export type ItemSlot = 'toolbar' | 'navbar' | 'status-bar' | 'node' | 'edge' | 'canvas';

/** A view a plugin registers: its id, where it appears (inspector, debug, or tab), its label, and the ES module that draws it. */
export interface ViewConfig {
  id: string;
  /** Where it appears: a panel in the inspector or debug area, or a tab type that `ui.openTab` opens. */
  target: 'inspector' | 'debug' | 'tab';
  label: string;
  icon?: ItemIcon;
  /** An ES module (up to 512 KiB) that exports `mount(root, view)`. It runs in its own frame. */
  source: string;
  /** Called with whatever the view sends through `view.send`. */
  onMessage?: (data: unknown) => void | Promise<void>;
}

/** What a view module receives from the host. */
export interface ViewHandle {
  /** Send data to the plugin's `onMessage`. */
  send(data: unknown): Promise<unknown>;
  /** Data the plugin sent with `api.ui.postToView`. */
  onMessage(fn: (data: unknown) => void): void;
  /** The state saved for this tab (plugin tabs), or null. */
  getState(): unknown;
  /** Save JSON (up to 64 KiB) with this tab; it comes back from `getState` when the tab is restored. */
  setState(state: unknown): Promise<unknown>;
  /** Host theme variables (`--bg-primary`, `--accent`, ...) arrive here and are applied for you. */
  onTheme(fn: (vars: Record<string, string>) => void): void;
}

/** The module a view frame loads. */
export interface ViewModule {
  mount(root: HTMLElement, view: ViewHandle): void | Promise<void>;
}

// Nodes
