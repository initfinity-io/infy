// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { NodeError } from '@initfinity/node-api';

/**
 * A host function a node needs, bound to its context. Hosts provide `reveal`, `emit` and `suspend` only to the nodes
 * that declare them, so a missing one is a clear error and not a crash.
 */
export function hostFn<C extends object, K extends keyof C>(ctx: C, key: K): NonNullable<C[K]> {
  const fn = ctx[key];
  if (typeof fn !== 'function') throw new NodeError('unsupported', `This host does not provide ctx.${String(key)}.`);
  return fn.bind(ctx) as NonNullable<C[K]>;
}

/** The value, or a node error saying what was missing. */
export function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new NodeError('node-error', `Internal error: ${what} is missing.`);
  return value;
}
