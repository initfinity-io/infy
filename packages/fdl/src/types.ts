// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

/** How serious a diagnostic is. An `error` makes the result not ok; a `warning` does not, unless strict mode is on. */
export type Severity = 'error' | 'warning';

/** A problem found while parsing, formatting, or writing a flow, with a stable code and a message. */
export interface Diagnostic {
  severity: Severity;
  /** Stable machine-readable code, e.g. `duplicate-node-id`. */
  code: string;
  message: string;
  /** 1-based. */
  line: number;
  /** 1-based. */
  column: number;
  /** 1-based, exclusive. */
  endColumn?: number;
}

/** Highest FDL major version this package reads and writes. */
