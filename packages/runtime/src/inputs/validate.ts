// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Diagnostic } from '@initfinity/flow-schema';
import type { Json } from '../events/index.js';
import { checkValue, isObject, step, typeName, typesOf, uncheckedIn } from './schema.js';

/** How `validateInputs` treats values: `strict` converts nothing, `coerce` reads text the way a web form sends it. */
export type InputMode = 'strict' | 'coerce';

/** The values a run may start with, or why it may not. */
export type InputsResult =
  | { ok: true; inputs: { [name: string]: Json }; warnings: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

const NUMBER = /^-?\d+(\.\d+)?$/;
const BOOLEANS: { [text: string]: boolean } = { true: true, on: true, false: false, off: false };

/** Text as the first declared type it fits, or `undefined` when it fits none. */
function convert(text: string, types: string[]): Json | undefined {
  for (const t of types) {
    if ((t === 'number' || t === 'integer') && NUMBER.test(text)) {
      const n = Number(text);
      if (t === 'number' ? Number.isFinite(n) : Number.isSafeInteger(n) && !text.includes('.')) return n === 0 ? 0 : n;
    }
    if (t === 'boolean' && Object.hasOwn(BOOLEANS, text)) return BOOLEANS[text];
  }
  return undefined;
}

const CONVERTS = ['number', 'integer', 'boolean'];

/** The value with its text converted to what the schema declares, plus IF2104 for each text that cannot be. */
function coerce(schema: unknown, value: Json, path: string, label: string): { value: Json; failed: Diagnostic[] } {
  const types = typesOf(schema);
  if (types.includes('array') && isObject(schema) && (Array.isArray(value) || typeof value === 'string')) {
    if (typeof value === 'string' && types.includes('string')) return { value, failed: [] };
    const items = (Array.isArray(value) ? value : [value]).map((v, i) =>
      coerce(schema.items, v, `${path}/${i}`, `${label}[${i}]`),
    );
    return { value: items.map((i) => i.value), failed: items.flatMap((i) => i.failed) };
  }
  if (typeof value !== 'string' || types.includes('string') || !types.some((t) => CONVERTS.includes(t)))
    return { value, failed: [] };
  const converted = convert(value, types);
  if (converted !== undefined) return { value: converted, failed: [] };
  return {
    value,
    failed: [
      {
        code: 'IF2104',
        slug: 'input-coercion-failed',
        severity: 'error',
        message: `${label} cannot be read as ${types.join(' or ')}.`,
        path,
        expected: { type: types },
        found: 'string',
      },
    ],
  };
}

/**
 * Checks the values for a run against the inputs a flow declares, before the run starts, and fills in defaults. Hosts
 * call it; the run itself does not, so a resumed run is never checked again.
 *
 * `strict` is for tools and the command line. `coerce` is for web forms, where every value arrives as text: `"5"`
 * becomes a number, `"on"` becomes `true`, one value becomes a list of one, and an empty field counts as missing.
 * Diagnostics never contain a value.
 */
export function validateInputs(
  contract: { [name: string]: unknown } | undefined,
  raw: unknown,
  { mode }: { mode: InputMode },
): InputsResult {
  const declared = contract ?? {};
  if (raw !== undefined && !isObject(raw))
    return {
      ok: false,
      diagnostics: [
        {
          code: 'IF2102',
          slug: 'input-type',
          severity: 'error',
          message: `The inputs must be an object with a value for each name, not ${typeName(raw)}.`,
          path: '/inputs',
          expected: { type: ['object'] },
          found: typeName(raw),
        },
      ],
    };
  const given = (raw ?? {}) as { [name: string]: Json | undefined };
  const inputs: [string, Json][] = [];
  const diagnostics: Diagnostic[] = [];
  const warnings: Diagnostic[] = [];

  for (const [name, schema] of Object.entries(declared)) {
    const path = `/inputs${step(name)}`;
    const label = `Input ${name}`;
    let value = Object.hasOwn(given, name) ? given[name] : undefined;
    const types = typesOf(schema);
    if (mode === 'coerce' && value === '' && types.length > 0 && !types.includes('string')) value = undefined;
    if (value === undefined) {
      if (isObject(schema) && schema.default !== undefined) inputs.push([name, schema.default as Json]);
      else if (isObject(schema) && schema.required === true)
        diagnostics.push({
          code: 'IF2101',
          slug: 'input-missing',
          severity: 'error',
          message: `${label} is required.`,
          path,
          expected: { required: true },
        });
      continue;
    }
    const read = mode === 'coerce' ? coerce(schema, value, path, label) : { value, failed: [] };
    const problems = read.failed.length > 0 ? read.failed : checkValue(schema, read.value, path, label);
    diagnostics.push(...problems);
    inputs.push([name, read.value]);
  }
  for (const name of Object.keys(given)) {
    if (Object.hasOwn(declared, name)) continue;
    const strict = mode === 'strict';
    (strict ? diagnostics : warnings).push({
      code: 'IF2103',
      slug: 'input-unknown',
      severity: strict ? 'error' : 'warning',
      message: `The flow does not declare an input named ${name}${strict ? '' : ', so it was left out'}.`,
      path: `/inputs${step(name)}`,
      expected: Object.keys(declared),
    });
  }
  // fromEntries and not assignment, so an input called __proto__ is only a name.
  return diagnostics.length > 0
    ? { ok: false, diagnostics }
    : { ok: true, inputs: Object.fromEntries(inputs), warnings };
}

/** IF1409 (warning) for each rule in a flow's declared inputs that `validateInputs` does not enforce. */
export function uncheckedKeywords(contract: { [name: string]: unknown } | undefined): Diagnostic[] {
  return Object.entries(contract ?? {}).flatMap(([name, schema]) => {
    // On a port, `required: true` marks the input itself, and is always enforced.
    const { required, ...rest } = isObject(schema) ? schema : {};
    const rules = typeof required === 'boolean' ? rest : schema;
    return uncheckedIn(rules, `/inputs${step(name)}`).map(({ path, keyword }) => ({
      code: 'IF1409',
      slug: 'contract-keyword-unchecked',
      severity: 'warning' as const,
      message: `Input ${name} uses "${keyword}" in a way that is not checked, so a value that breaks it can reach the flow.`,
      path,
      found: keyword,
    }));
  });
}
