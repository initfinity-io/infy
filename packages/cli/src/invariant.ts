// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

/** Returns the value, or throws a clear error when a fact the code relies on does not hold. */
export function defined<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Internal error: ${what} is missing.`);
  return value;
}

/** A capture group that the pattern always fills. */
export function group(match: RegExpMatchArray, index: number): string {
  return defined(match[index], `capture group ${index}`);
}
