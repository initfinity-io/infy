// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
/** How serious a finding is: `error`, `warning`, or `info`. */
export type Severity = 'error' | 'warning' | 'info';

/** A compile or check finding. `code` and `slug` are listed by `infy explain`. */
export interface Diagnostic {
  code: string;
  slug: string;
  severity: Severity;
  message: string;
  /** Node id, edge index or flow-level path the finding is about. */
  node?: string;
  path?: string;
  /** Plain values describing the mismatch, English-free. */
  expected?: unknown;
  found?: unknown;
  /** Ordered, best first. */
  fixes?: Fix[];
}

/**
 * A suggested repair for a diagnostic: a title and a JSON patch. `safe` is true only when applying it cannot change
 * run behavior or widen permissions.
 */
export interface Fix {
  title: string;
  /** True only when applying the patch cannot change run behavior or widen permissions. */
  safe: boolean;
  /** RFC 6902 patch against the flow JSON; present only when the change is mechanical. */
  patch?: PatchOp[];
}

/** One RFC 6902 JSON Patch operation (`add`, `replace`, `test`, `remove`, `move`, or `copy`). */
export type PatchOp =
  | { op: 'add' | 'replace' | 'test'; path: string; value: unknown }
  | { op: 'remove'; path: string }
  | { op: 'move' | 'copy'; from: string; path: string };
