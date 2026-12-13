// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import type { PluginSettingField } from './api.js';
/** A capability a plugin lists in its manifest; the user approves the list when enabling the plugin. */
export type PluginCapability =
  | 'ui'
  | 'engine'
  | 'commands'
  | 'settings'
  | 'hotkeys'
  | 'fs'
  | 'events'
  | 'clipboard'
  | 'credentials'
  | 'notifications'
  /** Node inputs and outputs through the node hooks and `afterFlowExecute`. These can hold user data; users see a warning. */
  | 'outputs'
  /** Read the canvas you are looking at: node ids, types, titles (clipped), positions, edges, selection and viewport. Never field values or outputs. */
  | 'canvas'
  | 'rooms'
  | 'assistant';

/** `'code'` (default) runs a plugin frame. `'data'` carries starter flows only: no code, no capabilities, no network. */
export type PluginKind = 'code' | 'data';

/** Text a person reads, in English and optionally German and Spanish. English is required. */
export interface LocalizedText {
  en: string;
  de?: string;
  es?: string;
}

/** One starter flow a data package adds to the template gallery. */
export interface TemplateEntry {
  /** Lowercase letters, digits, dash and underscore, up to 40. The gallery shows it as `<plugin>/<id>`. */
  id: string;
  /** Path inside the package, `flows/<name>.fdl`. */
  file: string;
  category: 'monitoring' | 'reporting' | 'integration' | 'ai' | 'data' | 'utilities';
  trigger: 'cron' | 'http' | 'manual';
  /** Credential kinds the user must provide; each shows as a checklist entry. */
  credentials: Array<'webhookUrl' | 'openaiKey'>;
  schedule?: 'every_5_min' | 'every_10_min' | 'every_15_min' | 'daily_9am' | 'weekly_monday' | 'weekdays_9am';
  /** Runs on the user's device only. */
  local?: boolean;
  /** Up to 60 characters. */
  title: LocalizedText;
  /** Up to 300 characters. */
  description: LocalizedText;
}

/**
 * A plugin's manifest: its name, version, and kind, and the starter flows, capabilities, network hosts, hooks, and
 * settings it declares.
 */
export interface PluginManifest {
  /** Unique plugin identifier: lowercase letters, digits and hyphens, starting with a letter. */
  name: string;
  /** `'data'` for a package of starter flows with no code (see `templates`). Default `'code'`. */
  kind?: PluginKind;
  /** The starter flows of a `kind: 'data'` package, up to 20. */
  templates?: TemplateEntry[];
  /** Semver version. */
  version: string;
  description?: string;
  /** Plugin API version this plugin was written against. */
  apiVersion?: string;
  author?: string;
  /** The license users get for this plugin: an SPDX id such as `MIT`, or `LicenseRef-...`. Required to publish to the catalog. */
  license?: string;
  /** Where to report a security problem: an email address or an https address. Required to publish to the catalog. */
  security?: string;
  /** Capabilities the plugin uses; the user approves them when enabling the plugin. */
  capabilities?: PluginCapability[];
  /**
   * Exact hostnames the plugin may reach (for example `api.example.com`). Enforced by the sandbox frame's
   * content security policy; no wildcards, IP addresses, ports or paths. Empty or missing means no network.
   */
  network?: string[];
  /**
   * Hooks that run for every node and so cost a round trip each time. A sandboxed plugin must list
   * `'beforeNodeExecute'` here to tap it.
   */
  hooks?: Array<'beforeNodeExecute'>;
  /** Options the user can set, drawn by the host as a form (up to 24 fields). Read them with `api.options`. */
  settings?: PluginSettingField[];
}

// Shapes plugins receive or send
