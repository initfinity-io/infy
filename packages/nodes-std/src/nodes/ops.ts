// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { NodeError } from '@initfinity/node-api';

/** The tests a routing node can make of a value. `std.if` offers the first nine; `std.switch` offers all of them. */
export const CONDITION_OPS = [
  'truthy',
  'falsy',
  'nullish',
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'startsWith',
  'endsWith',
  'matches',
] as const;

/** Longest pattern and text the `matches` test will run, so one rule cannot hold the run on a runaway expression. */
const MAX_PATTERN = 200;
const MAX_TEXT = 100_000;

/** Equality as the editor node did it: by JSON text, so `5` and `"5"` differ. */
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether `value` passes the test `op` against `than`. An unknown operator or an invalid pattern fails the node. */
export function holds(op: string, value: unknown, than: unknown): boolean {
  switch (op) {
    case 'truthy':
      return Boolean(value);
    case 'falsy':
      return !value;
    case 'nullish':
      return value == null;
    case 'eq':
      return same(value, than);
    case 'neq':
      return !same(value, than);
    case 'gt':
      return Number(value) > Number(than);
    case 'gte':
      return Number(value) >= Number(than);
    case 'lt':
      return Number(value) < Number(than);
    case 'lte':
      return Number(value) <= Number(than);
    case 'contains':
      if (Array.isArray(value)) return value.some((item) => same(item, than));
      return typeof value === 'string' && value.includes(String(than ?? ''));
    case 'startsWith':
      return typeof value === 'string' && value.startsWith(String(than ?? ''));
    case 'endsWith':
      return typeof value === 'string' && value.endsWith(String(than ?? ''));
    case 'matches': {
      const pattern = String(than ?? '');
      if (pattern.length > MAX_PATTERN)
        throw new NodeError('bad-pattern', `The pattern is longer than ${MAX_PATTERN} characters.`);
      if (typeof value !== 'string') return false;
      if (value.length > MAX_TEXT) throw new NodeError('too-long', `The text is longer than ${MAX_TEXT} characters.`);
      try {
        return new RegExp(pattern).test(value);
      } catch (e) {
        throw new NodeError('bad-pattern', e instanceof Error ? e.message : 'The pattern is not a valid expression.');
      }
    }
    default:
      throw new NodeError('bad-op', `Unknown operator ${op}.`);
  }
}
