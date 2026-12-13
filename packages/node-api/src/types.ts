// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
/** Value and port types. Every type maps to WIT: string, f64, bool, list, record, option and blob (resource handle). */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A content-addressed media handle. Ordinary value to the scheduler; bytes never enter events or traces. */
export interface Blob {
  $blob: string;
  mime: string;
  size: number;
}

/** The data kinds a port can carry. */
export type PortKind = 'any' | 'string' | 'number' | 'boolean' | 'json' | 'array' | 'object' | 'blob' | 'trigger';

/** The type of a port: a kind, with item and shape details for arrays and objects. */
export interface PortType {
  kind: PortKind;
  /** Arrays: the item type. Ports typed `array` collect one value per inbound edge. */
  items?: PortType;
  /** Blobs: mime pattern such as `image/*`. */
  mime?: string;
  optional?: boolean;
  description?: string;
}

/**
 * A capability a node asks the host for: `net`, `fs`, `env`, `exec`, `secrets`, `blob`, `secrets:raw`, or a named
 * `cap:` capability.
 */
export type Needs = 'net' | 'fs' | 'env' | 'exec' | 'secrets' | 'blob' | 'secrets:raw' | `cap:${string}`;

/** The type of a configuration field: a scalar, a choice from a list, or a credential reference. */
export type FieldType =
  | { kind: 'string' | 'number' | 'boolean' | 'json'; default?: Json; optional?: boolean }
  | { kind: 'select'; options: readonly string[]; default?: string; optional?: boolean }
  | { kind: 'credential'; scheme?: CredentialScheme; optional?: boolean };

/** How the host places a credential on a request. `bearer` is the default. A `basic` value is `user:password`. */
export type CredentialScheme =
  | { type: 'bearer' }
  | { type: 'basic' }
  | { type: 'header'; name: string }
  | { type: 'query'; name: string }
  /** The credential's value is the whole request URL (a chat webhook URL is itself the secret). The host must still be in the node's `needs.net`. */
  | { type: 'url' };

/** An opaque handle to a stored credential. Node code can pass it to `ctx.fetch` but cannot read the secret. */
export interface Credential {
  /** Opaque handle. Pass it to ctx.fetch; node code cannot read the secret. */
  readonly $credential: string;
  /** The scheme declared on the config field; absent means bearer. */
  readonly scheme?: CredentialScheme;
}
