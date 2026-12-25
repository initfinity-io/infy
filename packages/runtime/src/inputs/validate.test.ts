// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type InputMode, uncheckedKeywords, validateInputs } from './index.js';

const DIR = join(__dirname, '../../corpus/inputs');
interface Brief {
  code: string;
  path: string;
}
interface Area {
  title: string;
  contract: { [name: string]: unknown };
  mode: InputMode;
  cases: { raw: unknown; expect: { inputs?: object; warnings?: Brief[]; diagnostics?: Brief[] } }[];
}
const brief = (d: { code: string; path?: string }[]) => d.map(({ code, path }) => ({ code, path }));

describe('the inputs corpus', () => {
  for (const name of readdirSync(DIR)) {
    const area = JSON.parse(readFileSync(join(DIR, name, 'case.json'), 'utf8')) as Area;
    describe(`${name}: ${area.title}`, () => {
      for (const c of area.cases)
        it(JSON.stringify(c.raw), () => {
          const r = validateInputs(area.contract, c.raw, { mode: area.mode });
          expect(
            r.ok
              ? { inputs: r.inputs, ...(r.warnings.length > 0 ? { warnings: brief(r.warnings) } : {}) }
              : { diagnostics: brief(r.diagnostics) },
          ).toEqual(c.expect);
          expect(JSON.stringify(validateInputs(area.contract, c.raw, { mode: area.mode }))).toBe(JSON.stringify(r));
        });
    });
  }
});

describe('validateInputs', () => {
  it('never repeats a value', () => {
    const secret = 'sk-SENTINEL';
    const schemas = [
      { type: 'integer' },
      { enum: ['a'] },
      { const: 'a' },
      { type: 'string', maxLength: 2 },
      { type: 'string', pattern: '^z' },
      { type: 'string', format: 'email' },
      { type: 'boolean' },
      { type: 'array', items: { type: 'integer' } },
      false,
    ];
    for (const mode of ['strict', 'coerce'] as const)
      for (const s of schemas)
        for (const raw of [secret, [secret], { k: secret }]) {
          const r = validateInputs({ v: s }, { v: raw }, { mode });
          if (!r.ok) expect(JSON.stringify(r)).not.toContain('SENTINEL');
        }
    expect(validateInputs({ v: { type: 'integer' } }, { v: secret }, { mode: 'coerce' }).ok).toBe(false);
  });

  it('takes names from Object.prototype as plain names', () => {
    const raw = JSON.parse('{"__proto__":{"x":1},"constructor":2}');
    const r = validateInputs({}, raw, { mode: 'strict' });
    expect(r.ok ? [] : r.diagnostics.map((d) => d.path)).toEqual(['/inputs/__proto__', '/inputs/constructor']);
    const own = validateInputs(JSON.parse('{"__proto__":{"type":"object"}}'), raw, { mode: 'coerce' });
    expect(own.ok && Object.hasOwn(own.inputs, '__proto__')).toBe(true);
    expect(validateInputs({ toString: { required: true } }, {}, { mode: 'strict' }).ok).toBe(false);
  });

  it('accepts anything for no values and no contract', () => {
    expect(validateInputs(undefined, undefined, { mode: 'strict' })).toEqual({ ok: true, inputs: {}, warnings: [] });
  });

  it('checks a long hostile email quickly', () => {
    const t = performance.now();
    validateInputs({ e: { format: 'email' } }, { e: `a@${'a.'.repeat(100_000)}` }, { mode: 'strict' });
    expect(performance.now() - t).toBeLessThan(200);
  });
});

describe('uncheckedKeywords', () => {
  const at = (s: unknown) => uncheckedKeywords({ v: s }).map((d) => d.path);
  it('is quiet about rules that are checked and notes that check nothing', () => {
    expect(at({ type: 'string', required: true, title: 'T', description: 'd', default: 'x', examples: ['y'] })).toEqual(
      [],
    );
    expect(
      at({ type: 'object', required: ['a'], properties: { a: { minLength: 1 } }, additionalProperties: false }),
    ).toEqual([]);
    expect(at({ type: 'string', 'x-multiline': true, items: { 'x-a': 1 } })).toEqual([]);
    expect(at(true)).toEqual([]);
  });
  it('finds rules at any depth, and known rules it cannot use', () => {
    expect(at({ multipleOf: 2 })).toEqual(['/inputs/v/multipleOf']);
    expect(at({ items: { properties: { 'a/b': { oneOf: [] } } } })).toEqual(['/inputs/v/items/properties/a~1b/oneOf']);
    expect(at({ properties: { a: { required: true } } })).toEqual(['/inputs/v/properties/a/required']);
    for (const s of [{ pattern: '(' }, { format: 'ipv4' }, { type: 'date' }, { minimum: '1' }, { items: [{}] }])
      expect(at(s), JSON.stringify(s)).toHaveLength(1);
  });
});
