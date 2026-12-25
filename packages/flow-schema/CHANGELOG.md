# @initfinity/flow-schema

## 0.2.0

### Minor Changes

- bb1715a: A flow can be a tool for an AI agent. Set `tool: true` in the flow (in FDL, `tool=true` on its first line), declare its inputs and outputs, and describe it. `infy mcp serve` then offers it over MCP, `infy tools list` shows every such flow with the permissions it needs, `infy tools schema` prints its definition, and `infy tools call` runs it the way an agent would. A flow is served only with the permissions given at the start, and a run that waits for a person returns its prompt.
  
  An edge to `$output.<name>` in a top-level flow now gives that declared output its value. Before, such a flow passed the checks but stopped with an internal error when it ran. `infy run` shows the outputs under `result`, and the runtime exports `flowOutputs`. IF1314 warns only about an output the flow does not declare. `mcpToolOf` now makes a tool name every client accepts, adds a title, uses the description of the flow, and keeps the `required` list of an object input. New warning IF1410: a tool has no description, or an output that nothing is wired to.
- bb1715a: Inputs are checked before a run starts. The runtime exports `validateInputs`, with a `strict` mode for tools and the command line and a `coerce` mode that reads text the way a web form sends it. `infy run` now fills in the defaults a flow declares and checks the inputs even when `--input` is not given: it stops with IF2101 when a required input is missing, IF2102 when a value has the wrong type, and IF2103 when a value is for an input the flow does not declare, which includes every value given to a flow that declares no inputs. A flow that has required inputs without defaults no longer runs without them. A webhook trigger can set `inputMode` to `strict` or `coerce`, and `infy dev` then answers 422 to a payload that does not fit; without it, nothing changes. A rule in a flow's inputs that is not checked, such as `multipleOf`, gives the warning IF1409.
- bb1715a: Node.js 22.13 is now the oldest supported version, up from 22.0. It is the first Node 22 release where the built-in SQLite works without a flag. Node 24 and the standalone binaries are not affected.

## 0.1.1

### Patch Changes

- Publish every library from the release workflow, so npm trusted publishing is validated for each. No code changes.
