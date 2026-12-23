// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, type Json, NodeError, type PortType, port } from '@initfinity/node-api';
import { readPath } from './data.js';
import { CONDITION_OPS, holds } from './ops.js';

/** One branch of a Switch: it takes the input when `op` holds of the tested value against `value`. */
export interface SwitchRule {
  name: string;
  op: string;
  value?: Json;
}

const MAX_RULES = 32;
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

/** The rules in `config.rules`, or `undefined` when the list is not usable (wrong shape, bad or repeated name, unknown operator). */
export function parseSwitchRules(raw: unknown): SwitchRule[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_RULES) return undefined;
  const seen = new Set<string>();
  const rules: SwitchRule[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined;
    const { name, op, value } = entry as { name?: unknown; op?: unknown; value?: unknown };
    if (typeof name !== 'string' || !NAME.test(name) || name === 'fallback' || seen.has(name)) return undefined;
    if (typeof op !== 'string' || !(CONDITION_OPS as readonly string[]).includes(op)) return undefined;
    seen.add(name);
    rules.push({ name, op, ...(value === undefined ? {} : { value: value as Json }) });
  }
  return rules;
}

/** Ports that depend on config: one output per rule, then `fallback`. A bad rule list leaves the default ports, and `run` reports it. */
export function switchPorts(config: { [key: string]: unknown }): { outputs?: { [name: string]: PortType } } {
  const rules = parseSwitchRules(config.rules);
  if (!rules) return {};
  return { outputs: { ...Object.fromEntries(rules.map((r) => [r.name, port.any()])), fallback: port.any() } };
}

/**
 * Routes `in` to the output of the first rule that holds (or every rule that holds, in `all` mode). With no match
 * it goes to `fallback`. `path` tests a field of `in` instead of `in` itself; the value sent on is always all of `in`.
 */
export const switchNode = defineNode({
  type: 'switch',
  version: 1,
  inputs: { in: port.any() },
  outputs: { fallback: port.any() },
  config: {
    rules: field.json({ default: [] }),
    path: field.string({ optional: true }),
    mode: field.select(['first', 'all'], 'first'),
  },
  run: ({ in: v }, ctx) => {
    const rules = parseSwitchRules(ctx.config.rules);
    if (!rules)
      throw new NodeError(
        'bad-rules',
        `Rules must be a list of up to ${MAX_RULES} entries, each with a unique name (letters, digits, - and _, not "fallback"), an operator, and a value.`,
      );
    const path = String(ctx.config.path ?? '').trim();
    const tested = path ? readPath(v, path) : v;
    const all = String(ctx.config.mode ?? 'first') === 'all';
    const out: { [port: string]: Json } = {};
    for (const rule of rules) {
      if (!holds(rule.op, tested, rule.value)) continue;
      out[rule.name] = v as Json;
      if (!all) break;
    }
    if (Object.keys(out).length === 0) out.fallback = v as Json;
    return out as never;
  },
});

/** Fails the run, or sends the failure down the node's error edge, with a code and message of the author's choosing. */
export const stop = defineNode({
  type: 'stop',
  version: 1,
  inputs: { in: port.any({ optional: true }) },
  outputs: {},
  config: {
    message: field.string({ default: 'Stopped by a Stop node.' }),
    code: field.string({ default: 'stopped' }),
  },
  // What arrives on `in` rides along as the failure's `data`, so an error handler can see the item that was refused.
  run: ({ in: input }, ctx) => {
    const code = String(ctx.config.code ?? 'stopped');
    throw new NodeError(/^[a-z][a-z0-9-]{0,63}$/.test(code) ? code : 'stopped', String(ctx.config.message ?? ''), {
      ...(input === undefined ? {} : { data: input as Json }),
    });
  },
});
