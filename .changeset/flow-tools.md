---
'@initfinity/flow-schema': minor
'@initfinity/fdl': minor
'@initfinity/runtime': minor
'@initfinity/toolchain': minor
'@initfinity/cli': minor
---

A flow can be a tool for an AI agent. Set `tool: true` in the flow (in FDL, `tool=true` on its first line), declare its inputs and outputs, and describe it. `infy mcp serve` then offers it over MCP, `infy tools list` shows every such flow with the permissions it needs, `infy tools schema` prints its definition, and `infy tools call` runs it the way an agent would. A flow is served only with the permissions given at the start, and a run that waits for a person returns its prompt.

An edge to `$output.<name>` in a top-level flow now gives that declared output its value. Before, such a flow passed the checks but stopped with an internal error when it ran. `infy run` shows the outputs under `result`, and the runtime exports `flowOutputs`. IF1314 warns only about an output the flow does not declare. `mcpToolOf` now makes a tool name every client accepts, adds a title, uses the description of the flow, and keeps the `required` list of an object input. New warning IF1410: a tool has no description, or an output that nothing is wired to.
