// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Flow } from '@initfinity/flow-schema';
import type { Json } from '../events/index.js';
import { INPUT_NODE } from '../plan/subflow.js';
import { checkValue, isObject, step } from './schema.js';

/** The declared outputs of a finished run, by name, and what is wrong with them. */
export interface FlowOutputs {
  outputs: { [name: string]: Json };
  /** Each output that is missing though marked `required: true`, or that breaks its schema. Never contains a value. */
  problems: string[];
}

/**
 * Picks the declared outputs of a top-level flow out of what its nodes produced. `ports` is `state.outputs` of the run:
 * the last value of each `node.port`. An edge to `$output.<name>` says where an output comes from. With several, as after
 * a branch, the first one that has a value counts. An output nothing produced is left out.
 */
export function flowOutputs(
  flow: Pick<Flow, 'outputs' | 'edges'>,
  ports: { [port: string]: Json | undefined },
): FlowOutputs {
  const outputs: [string, Json][] = [];
  const problems: string[] = [];
  for (const [name, schema] of Object.entries(flow.outputs ?? {})) {
    const value = flow.edges
      .filter((e) => e.to === `$output.${name}`)
      .map((e) => (e.from.startsWith('$input.') ? `${INPUT_NODE}.${e.from.slice(7)}` : e.from))
      .map((from) => (Object.hasOwn(ports, from) ? ports[from] : undefined))
      .find((v) => v !== undefined);
    if (value === undefined) {
      if (isObject(schema) && schema.required === true) problems.push(`Output ${name} has no value.`);
      continue;
    }
    outputs.push([name, value]);
    problems.push(...checkValue(schema, value, `/outputs${step(name)}`, `Output ${name}`).map((d) => d.message));
  }
  return { outputs: Object.fromEntries(outputs), problems };
}
