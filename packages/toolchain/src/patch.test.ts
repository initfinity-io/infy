// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { describe, expect, it } from 'vitest';
import { applyPatch } from './patch.js';

describe('applyPatch and the prototype', () => {
  it('stores a key named __proto__ as a plain property', () => {
    const out = applyPatch<Record<string, unknown>>({}, [{ op: 'add', path: '/__proto__', value: { polluted: true } }]);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(Object.hasOwn(out, '__proto__')).toBe(true);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it('does not walk onto Object.prototype', () => {
    expect(() => applyPatch({}, [{ op: 'add', path: '/constructor/prototype/polluted', value: true }])).toThrow(
      /does not exist/,
    );
    expect(() => applyPatch({}, [{ op: 'add', path: '/__proto__/polluted', value: true }])).toThrow(/does not exist/);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it('still patches nested objects and arrays', () => {
    expect(
      applyPatch({ a: { b: [1, 2] } }, [
        { op: 'add', path: '/a/b/-', value: 3 },
        { op: 'replace', path: '/a/b/0', value: 9 },
      ]),
    ).toEqual({ a: { b: [9, 2, 3] } });
  });
});
