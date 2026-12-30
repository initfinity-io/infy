# @initfinity/toolchain

## 0.10.1

### Patch Changes

- @initfinity/runtime@0.10.1

## 0.10.0

### Patch Changes

- @initfinity/runtime@0.10.0

## 0.9.0

### Patch Changes

- @initfinity/runtime@0.9.0

## 0.8.1

### Patch Changes

- @initfinity/runtime@0.8.1

## 0.8.0

### Patch Changes

- @initfinity/runtime@0.8.0

## 0.7.0

### Patch Changes

- @initfinity/runtime@0.7.0

## 0.6.1

### Patch Changes

- @initfinity/runtime@0.6.1

## 0.6.0

### Minor Changes

- bb1715a: A flow can be a tool for an AI agent. Set `tool: true` in the flow (in FDL, `tool=true` on its first line), declare its inputs and outputs, and describe it. `infy mcp serve` then offers it over MCP, `infy tools list` shows every such flow with the permissions it needs, `infy tools schema` prints its definition, and `infy tools call` runs it the way an agent would. A flow is served only with the permissions given at the start, and a run that waits for a person returns its prompt.
  
  An edge to `$output.<name>` in a top-level flow now gives that declared output its value. Before, such a flow passed the checks but stopped with an internal error when it ran. `infy run` shows the outputs under `result`, and the runtime exports `flowOutputs`. IF1314 warns only about an output the flow does not declare. `mcpToolOf` now makes a tool name every client accepts, adds a title, uses the description of the flow, and keeps the `required` list of an object input. New warning IF1410: a tool has no description, or an output that nothing is wired to.
- bb1715a: Node.js 22.13 is now the oldest supported version, up from 22.0. It is the first Node 22 release where the built-in SQLite works without a flag. Node 24 and the standalone binaries are not affected.

### Patch Changes

- bb1715a: A keyword that starts with `x-` in the schema of an input or output is a hint, for example for a form that shows it. It gives no IF1409 warning, and changing one is not a breaking change for `infy check --against`.
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
  - @initfinity/flow-schema@0.2.0
  - @initfinity/runtime@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [23a95e4]
  - @initfinity/runtime@0.5.0

## 0.4.0

### Patch Changes

- @initfinity/runtime@0.4.0

## 0.3.0

### Patch Changes

- @initfinity/runtime@0.3.0

## 0.2.0

### Patch Changes

- @initfinity/runtime@0.2.0

## 0.1.2

### Patch Changes

- Updated dependencies
  - @initfinity/flow-schema@0.1.1
  - @initfinity/runtime@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [94cdcc2]
  - @initfinity/runtime@0.1.1
