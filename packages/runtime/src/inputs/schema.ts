// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Diagnostic } from '@initfinity/flow-schema';
import type { Json } from '../events/index.js';
import { canonicalJson } from '../plan/canonical.js';

/** A JSON Schema as a flow declares it for one port. */
export type Schema = { [keyword: string]: unknown };

export const isObject = (v: unknown): v is { [k: string]: unknown } =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The JSON type of a value. A whole number is an `integer`, which is also a `number`. */
export const typeName = (v: unknown): string =>
  v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;

/** The types a schema allows, or none when it does not say. */
export const typesOf = (s: unknown): string[] => {
  const t = isObject(s) ? s.type : undefined;
  return typeof t === 'string' ? [t] : Array.isArray(t) ? t.filter((x): x is string => typeof x === 'string') : [];
};

const TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'];
const isType = (v: unknown, t: string): boolean =>
  t === 'number' ? typeof v === 'number' : t === 'object' ? isObject(v) : typeName(v) === t;

/** A field name as one step of a JSON Pointer. */
export const step = (name: string): string => `/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d:([0-5]\d|60)(\.\d+)?(z|[+-]([01]\d|2[0-3]):[0-5]\d)$/i;
const isDate = (s: string): boolean => {
  const m = DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return days !== undefined && d >= 1 && d <= days;
};
const FORMATS: { [name: string]: (s: string) => boolean } = {
  uri: (s) => !/\s/.test(s) && URL.canParse(s),
  // Length first: it bounds the work the pattern can do.
  email: (s) => s.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(s),
  date: isDate,
  'date-time': (s) => isDate(s.slice(0, 10)) && /^[t ]$/i.test(s.charAt(10)) && TIME.test(s.slice(11)),
};

const compiled = (pattern: unknown): RegExp | undefined => {
  if (typeof pattern !== 'string') return undefined;
  try {
    return new RegExp(pattern);
  } catch {
    return undefined;
  }
};

const same = (a: unknown, b: unknown): boolean => canonicalJson(a) === canonicalJson(b);

/** Limits on a number, a string, or a list: the keyword, what it measures, and when it holds. */
const BOUNDS: [
  keyword: string,
  measure: (v: unknown) => number | undefined,
  holds: (n: number, limit: number) => boolean,
][] = (() => {
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
  // Characters, as JSON Schema counts them, and not UTF-16 units.
  const len = (v: unknown) => (typeof v === 'string' ? [...v].length : undefined);
  const items = (v: unknown) => (Array.isArray(v) ? v.length : undefined);
  const min = (n: number, l: number) => n >= l;
  const max = (n: number, l: number) => n <= l;
  return [
    ['minimum', num, min],
    ['maximum', num, max],
    ['exclusiveMinimum', num, (n, l) => n > l],
    ['exclusiveMaximum', num, (n, l) => n < l],
    ['minLength', len, min],
    ['maxLength', len, max],
    ['minItems', items, min],
    ['maxItems', items, max],
  ];
})();

const problem = (path: string, message: string, expected: unknown, value?: unknown): Diagnostic => ({
  code: 'IF2102',
  slug: 'input-type',
  severity: 'error',
  message,
  path,
  expected,
  ...(value === undefined ? {} : { found: typeName(value) }),
});

/**
 * Every way `value` breaks `schema`. Messages name the rule and the JSON type that was found, never the value, because
 * inputs can hold secrets.
 */
export function checkValue(schema: unknown, value: Json, path: string, label: string): Diagnostic[] {
  if (schema === false) return [problem(path, `${label} is not allowed.`, 'no value', value)];
  if (!isObject(schema)) return [];
  const types = typesOf(schema);
  if (types.length > 0 && !types.some((t) => isType(value, t)))
    return [problem(path, `${label} must be ${types.join(' or ')}, not ${typeName(value)}.`, { type: types }, value)];

  const out: Diagnostic[] = [];
  const fail = (keyword: string, limit: unknown, text: string) =>
    out.push(problem(path, `${label} ${text}.`, { [keyword]: limit }, value));
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => same(e, value)))
    fail('enum', schema.enum, `is not one of the ${schema.enum.length} allowed values`);
  if ('const' in schema && !same(schema.const, value)) fail('const', schema.const, 'is not the one allowed value');
  for (const [keyword, measure, holds] of BOUNDS) {
    const limit = schema[keyword];
    const n = typeof limit === 'number' ? measure(value) : undefined;
    if (n !== undefined && !holds(n, limit as number)) fail(keyword, limit, `breaks ${keyword} ${limit}`);
  }
  if (typeof value === 'string') {
    const pattern = compiled(schema.pattern);
    if (pattern && !pattern.test(value)) fail('pattern', schema.pattern, 'does not match its pattern');
    const format = typeof schema.format === 'string' && Object.hasOwn(FORMATS, schema.format) ? schema.format : '';
    if (format && !FORMATS[format]?.(value)) fail('format', format, `is not a valid ${format}`);
  }
  if (Array.isArray(value) && (isObject(schema.items) || schema.items === false))
    value.forEach((v, i) => out.push(...checkValue(schema.items, v, `${path}/${i}`, `${label}[${i}]`)));
  if (isObject(value)) {
    const props = isObject(schema.properties) ? schema.properties : {};
    if (Array.isArray(schema.required))
      for (const name of schema.required)
        if (typeof name === 'string' && !Object.hasOwn(value, name))
          out.push(problem(path + step(name), `${label}.${name} is missing.`, { required: true }));
    for (const [name, v] of Object.entries(value)) {
      const sub = Object.hasOwn(props, name) ? props[name] : schema.additionalProperties;
      if (sub !== undefined) out.push(...checkValue(sub, v as Json, path + step(name), `${label}.${name}`));
    }
  }
  return out;
}

/** Keywords that describe a value and never refuse one. */
const NOTES = new Set([
  'title',
  'description',
  'default',
  'examples',
  'deprecated',
  'readOnly',
  'writeOnly',
  '$comment',
  '$id',
  '$schema',
]);
const CHECKED = new Set([
  'type',
  'enum',
  'const',
  'pattern',
  'format',
  'items',
  'properties',
  'required',
  'additionalProperties',
  ...BOUNDS.map(([k]) => k),
]);

const isLimit = (v: unknown): boolean => typeof v === 'number';
/** Whether a keyword the validator knows also has a value it can use, such as a pattern that compiles. */
function usable(keyword: string, v: unknown): boolean {
  if (keyword === 'pattern') return compiled(v) !== undefined;
  if (keyword === 'format') return typeof v === 'string' && Object.hasOwn(FORMATS, v);
  if (keyword === 'type') {
    const all = Array.isArray(v) ? v : [v];
    return all.length > 0 && all.every((t) => typeof t === 'string' && TYPES.includes(t));
  }
  if (keyword === 'enum' || keyword === 'required') return Array.isArray(v);
  if (keyword === 'items') return isObject(v) || typeof v === 'boolean';
  if (BOUNDS.some(([k]) => k === keyword)) return isLimit(v);
  return true;
}

/** Each place in a schema whose rule the validator does not enforce: its path, and the keyword there. */
export function uncheckedIn(schema: unknown, path: string): { path: string; keyword: string }[] {
  if (!isObject(schema)) return [];
  const out: { path: string; keyword: string }[] = [];
  for (const [keyword, v] of Object.entries(schema)) {
    // `x-` keywords are hints for whoever shows the value, such as a form.
    if (NOTES.has(keyword) || keyword.startsWith('x-')) continue;
    if (!CHECKED.has(keyword) || !usable(keyword, v)) out.push({ path: path + step(keyword), keyword });
  }
  if (isObject(schema.properties))
    for (const [name, sub] of Object.entries(schema.properties))
      out.push(...uncheckedIn(sub, `${path}/properties${step(name)}`));
  out.push(...uncheckedIn(schema.items, `${path}/items`));
  out.push(...uncheckedIn(schema.additionalProperties, `${path}/additionalProperties`));
  return out;
}
