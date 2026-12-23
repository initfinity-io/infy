// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, NodeError, port } from '@initfinity/node-api';

/**
 * Runs a callee flow once for each item of a list. `flow` is the callee: it takes `item` (and `index`) as inputs and returns
 * one output named `result`. `out` holds the results in the order of `in`. Up to `concurrency` items run at once (1 to 16,
 * default 1). With `onError` of `fail` the first failing item stops the rest and fails the map; with `continue` a failed item
 * leaves `null` in `out` and an entry `{ index, code, message, node }` in `errors`. The runtime runs the callee itself, so
 * this definition never runs.
 */
export const map = defineNode({
  type: 'map',
  version: 1,
  inputs: { in: port.any() },
  outputs: { out: port.array(port.any()), errors: port.array(port.any()) },
  config: {
    flow: field.json(),
    concurrency: field.number({ default: 1 }),
    onError: field.select(['fail', 'continue'], 'fail'),
  },
  run: () => {
    throw new NodeError('map-not-run', 'A map node is run by the runtime, not as a node.');
  },
});
