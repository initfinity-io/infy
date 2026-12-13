// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC

/** Returns the value, or throws a clear error when a fact the engine relies on does not hold. */
export function defined<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Engine invariant broken: ${what} is missing.`);
  return value;
}

/** The entry a map must hold; its absence is an engine bug, not a user error. */
export function lookup<K, V>(map: ReadonlyMap<K, V>, key: K): V {
  const value = map.get(key);
  if (value === undefined) throw new Error(`Engine invariant broken: no entry for ${String(key)}.`);
  return value;
}

/** The element an index must hold. */
export function at<T>(list: ArrayLike<T>, index: number): T {
  if (index < 0 || index >= list.length) throw new Error(`Engine invariant broken: no element at ${index}.`);
  return list[index] as T;
}

/** The property a record must hold for this key. */
export function field<T>(record: { readonly [key: string]: T }, key: string): T {
  const value = record[key];
  if (value === undefined) throw new Error(`Engine invariant broken: no entry for ${key}.`);
  return value;
}
