# @initfinity/fdl

## 1.1.0

### Minor Changes

- bb1715a: A flow can be a tool for an AI agent. Set `tool: true` in the flow (in FDL, `tool=true` on its first line), declare its inputs and outputs, and describe it. `infy mcp serve` then offers it over MCP, `infy tools list` shows every such flow with the permissions it needs, `infy tools schema` prints its definition, and `infy tools call` runs it the way an agent would. A flow is served only with the permissions given at the start, and a run that waits for a person returns its prompt.
  
  An edge to `$output.<name>` in a top-level flow now gives that declared output its value. Before, such a flow passed the checks but stopped with an internal error when it ran. `infy run` shows the outputs under `result`, and the runtime exports `flowOutputs`. IF1314 warns only about an output the flow does not declare. `mcpToolOf` now makes a tool name every client accepts, adds a title, uses the description of the flow, and keeps the `required` list of an object input. New warning IF1410: a tool has no description, or an output that nothing is wired to.
- bb1715a: Node.js 22.13 is now the oldest supported version, up from 22.0. It is the first Node 22 release where the built-in SQLite works without a flag. Node 24 and the standalone binaries are not affected.

### Patch Changes

- bb1715a: FDL reads and writes edges from `$input.<name>` and to `$output.<name>`. Before, it left them out with a warning, so a flow with inputs could not be written in FDL.
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
  - @initfinity/flow-schema@0.2.0

## 1.0.1

### Patch Changes

- Publish every library from the release workflow, so npm trusted publishing is validated for each. No code changes.
- Updated dependencies
  - @initfinity/flow-schema@0.1.1
