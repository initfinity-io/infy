# @initfinity/cli

## 0.10.1

### Patch Changes

- **Fixed:** Ctrl-C now stops `initfinity run`, `initfinity trigger fire`, and `initfinity tools call` while a node is still working, such as a model or a website that is slow to answer. The run ends as canceled, with exit code 12. Before, the first Ctrl-C did nothing.
- @initfinity/client@0.10.1
  - @initfinity/host-node@0.10.1
  - @initfinity/nodes-std@0.10.1
  - @initfinity/runtime@0.10.1
  - @initfinity/toolchain@0.10.1

## 0.10.0

### Minor Changes

- **Changed:** `initfinity mcp` no longer offers the tools `docs_llms` and `version` in its `read`, `authoring`, and `local` sets, so the tool list takes less of an agent's context. `docs_search` and `doctor` cover the same questions, and `--tools all` still has both.

### Patch Changes

- @initfinity/client@0.10.0
  - @initfinity/host-node@0.10.0
  - @initfinity/nodes-std@0.10.0
  - @initfinity/runtime@0.10.0
  - @initfinity/toolchain@0.10.0

## 0.9.0

### Minor Changes

- Agents can now run what they write.
  
  - `initfinity mcp --tools local` adds `run` and `test` to the authoring tools. A flow the agent runs reaches only what you allow when you start the server, with `--allow-net`, `--allow-fs`, `--allow-mcp`, or `--allow-llm`. **Changed:** tools of `--tools all` no longer accept those permissions as arguments; pass them to `initfinity mcp` instead.
  - `check` warns when a node calls a host the flow does not declare (`host-not-declared`). With `--strict`, such a flow now fails the check. A refused run names the line to add, and the example from `nodes describe` includes it.
  - The agent skill and `AGENTS.md` text teach the whole loop: write, check, run, read the result, and repair. The skill is also in the repository, for `npx skills add initfinity-io/infy`.
  - Requests that set no `User-Agent` now send one, so services that require it, such as the GitHub API, work.
  - `initfinity nodes` and other half-typed commands list what may follow, and the columns of `--help` line up.

### Patch Changes

- Updated dependencies
  - @initfinity/host-node@0.9.0
  - @initfinity/nodes-std@0.9.0
  - @initfinity/client@0.9.0
  - @initfinity/runtime@0.9.0
  - @initfinity/toolchain@0.9.0

## 0.8.1

### Patch Changes

- The tools of `initfinity mcp` now tell an agent when to use each one, which tool to use instead, and what to expect back, and they carry titles. Tools that need the network and could only fail there are gone: `plugin_status` and `plugin_terms` from the default set, and `deploy`, `plugin_publish`, and `plugin_withdraw` from `--tools all`. Use those commands in a terminal.
- The npm package carries the name the official MCP Registry uses to confirm who owns a listing.
- The FDL examples in the documentation, the agent skill, and the MCP syntax resource now use only standard nodes, so they pass `check` and run on your machine; some used nodes that exist only in the web app. The syntax page also explains how a node declares the hosts it calls. Run `initfinity agent install --update` to refresh a skill you already installed.
- Updated dependencies [d3d7523]
  - @initfinity/host-node@0.8.1
  - @initfinity/nodes-std@0.8.1
  - @initfinity/client@0.8.1
  - @initfinity/runtime@0.8.1
  - @initfinity/toolchain@0.8.1

## 0.8.0

### Minor Changes

- 6f04be7: New command `gen` writes a flow from a description: `infy gen multiply.fdl --prompt "multiply two numbers"`. It uses your own model server, your signed-in account, or a provider key you already have set, and it saves the file only when the flow passes `check`.
- 6f04be7: `gen --edit` changes an existing flow from a description: `infy gen multiply.fdl --edit --prompt "add a third number"`. It shows the difference and any new access, and saves only when you agree (or pass `--yes`). It keeps the flow's id and layout, and it stops before sending a file that seems to hold a secret.
  
  Commands that ask for confirmation, such as `runs prune`, `test --update`, and `eval --live`, now really ask in a terminal; before, they always took no for an answer. Nobody is asked with `--json`, in CI, or when `INITFINITY_NON_INTERACTIVE` is set.
  
  `diff` now also reports changes to a flow's inputs, outputs, triggers, modules, MCP servers, description, and limits, and shows the settings of added nodes. Before, it called two flows identical when only those differed, and `flows diff` and `flows link` compared them the same way.
- 6f04be7: `gen --verify` runs a new or edited flow on an example before saving it, with no permissions and for at most 10 seconds, and asks for one more fix when the result is wrong. Give your own example with `--input` and `--expect`, or let the model write one; the result says which.
- 6f04be7: `gen` can use a program on your machine as its AI. Set `INFY_LLM_COMMAND` to a command that reads a prompt on standard input and prints the reply. It starts without a shell, in an empty temporary folder, and does not receive your Initfinity tokens.

### Patch Changes

- Updated dependencies [6f04be7]
  - @initfinity/host-node@0.8.0
  - @initfinity/nodes-std@0.8.0
  - @initfinity/client@0.8.0
  - @initfinity/runtime@0.8.0
  - @initfinity/toolchain@0.8.0

## 0.7.0

### Minor Changes

- 6194193: `infy tools call` prints only what the flow declares, which costs an agent far fewer tokens. **Breaking:** `outputs` and `trace` are left out of a call that succeeded. Add `--trace` to get them back. A run that failed, was refused, or is waiting still has both, and `infy run` is unchanged.
  
  The instructions `infy agent install` writes now use `--text` to look up nodes, which is about half the size of the JSON. Text that comes from a plugin is marked as such in that form too. Run `infy agent install --update` to refresh a project.

### Patch Changes

- @initfinity/client@0.7.0
  - @initfinity/host-node@0.7.0
  - @initfinity/nodes-std@0.7.0
  - @initfinity/runtime@0.7.0
  - @initfinity/toolchain@0.7.0

## 0.6.1

### Patch Changes

- 585b57a: The node catalog built into `infy` lists the table nodes and the paging fields of `std.http`, so `infy nodes list` shows them.
- Updated dependencies [585b57a]
  - @initfinity/catalog@0.4.0
  - @initfinity/client@0.6.1
  - @initfinity/host-node@0.6.1
  - @initfinity/nodes-std@0.6.1
  - @initfinity/runtime@0.6.1
  - @initfinity/toolchain@0.6.1

## 0.6.0

### Minor Changes

- bb1715a: A flow can be a tool for an AI agent. Set `tool: true` in the flow (in FDL, `tool=true` on its first line), declare its inputs and outputs, and describe it. `infy mcp serve` then offers it over MCP, `infy tools list` shows every such flow with the permissions it needs, `infy tools schema` prints its definition, and `infy tools call` runs it the way an agent would. A flow is served only with the permissions given at the start, and a run that waits for a person returns its prompt.
  
  An edge to `$output.<name>` in a top-level flow now gives that declared output its value. Before, such a flow passed the checks but stopped with an internal error when it ran. `infy run` shows the outputs under `result`, and the runtime exports `flowOutputs`. IF1314 warns only about an output the flow does not declare. `mcpToolOf` now makes a tool name every client accepts, adds a title, uses the description of the flow, and keeps the `required` list of an object input. New warning IF1410: a tool has no description, or an output that nothing is wired to.
- bb1715a: Inputs are checked before a run starts. The runtime exports `validateInputs`, with a `strict` mode for tools and the command line and a `coerce` mode that reads text the way a web form sends it. `infy run` now fills in the defaults a flow declares and checks the inputs even when `--input` is not given: it stops with IF2101 when a required input is missing, IF2102 when a value has the wrong type, and IF2103 when a value is for an input the flow does not declare, which includes every value given to a flow that declares no inputs. A flow that has required inputs without defaults no longer runs without them. A webhook trigger can set `inputMode` to `strict` or `coerce`, and `infy dev` then answers 422 to a payload that does not fit; without it, nothing changes. A rule in a flow's inputs that is not checked, such as `multipleOf`, gives the warning IF1409.
- bb1715a: Node.js 22.13 is now the oldest supported version, up from 22.0. It is the first Node 22 release where the built-in SQLite works without a flag. Node 24 and the standalone binaries are not affected.
- bb1715a: Three standard nodes use a table in a SQLite file as a store. `std.table.upsert` adds rows and updates the ones whose key exists, and says which rows were new or changed. To mirror a source, its `missing` setting can also date or delete the stored rows that the source no longer has; a call with no rows never removes any. `std.table.append` always adds rows. `std.table.find` reads rows by matching values, conditions, sort order, and limit. They need `--allow-fs` for the file. Rows are written in one transaction, new fields become columns unless `newColumns` says otherwise, and what `std.table.find` returns is tainted, so it asks before it reaches a gated sink. Hosts supply a SQLite engine through the new `tables` option.

### Patch Changes

- Updated dependencies [a7583c1]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
  - @initfinity/catalog@0.3.0
  - @initfinity/fdl@1.1.0
  - @initfinity/flow-schema@0.2.0
  - @initfinity/runtime@0.6.0
  - @initfinity/toolchain@0.6.0
  - @initfinity/nodes-std@0.6.0
  - @initfinity/client@0.6.0
  - @initfinity/host-node@0.6.0
  - @initfinity/node-api@0.2.0
  - @initfinity/plugin-sdk@0.2.0

## 0.5.0

### Minor Changes

- 23a95e4: New `std.map` node: it runs an inline callee flow once for each item of a list (the callee takes `item` and `index` and returns `result`), with up to 16 items at once (`concurrency`, default 1), results in input order, and at most 1,000 items. `onError` is `fail` (the first failing item cancels the rest and fails the map with `map-failed`, IF2004, carrying the item's index) or `continue` (a failed item leaves `null` and an entry in `errors`). Items wait for a person and resume like any subflow. The runtime gains the scheduler support (`ResolvedType.map`, `Act.map`).
  
  A node's `NodeError.data` now reaches error edges (up to 64 KB of JSON), and `std.stop` sends its input along as that data.

### Patch Changes

- Updated dependencies [23a95e4]
- Updated dependencies [23a95e4]
- Updated dependencies [23a95e4]
- Updated dependencies [23a95e4]
- Updated dependencies [23a95e4]
- Updated dependencies [23a95e4]
  - @initfinity/nodes-std@0.5.0
  - @initfinity/runtime@0.5.0
  - @initfinity/host-node@0.5.0
  - @initfinity/toolchain@0.5.0
  - @initfinity/client@0.5.0

## 0.4.0

### Minor Changes

- 9e1552e: `initfinity flows webhook-token status`, `new`, and `revoke` manage the secret infy.run address of a cloud flow. `new` prints the address once, since only a hash is kept, and replaces a live one; it needs the `flows:deploy` scope. `initfinity deploy` now says where the owner approves the bundle. The client gains `getFlowWebhookToken`, `issueFlowWebhookToken`, and `revokeFlowWebhookToken` for `/api/cli/v1/flows/{id}/webhook-token`.

### Patch Changes

- Updated dependencies [9e1552e]
  - @initfinity/client@0.4.0
  - @initfinity/host-node@0.4.0
  - @initfinity/nodes-std@0.4.0
  - @initfinity/runtime@0.4.0
  - @initfinity/toolchain@0.4.0

## 0.3.0

### Minor Changes

- 70b83cd: `initfinity usage` shows how much of your AI allowance is used this month and this week, in percent, on a paid plan. The client's `Usage` type gains an optional `aiAllowance`, which is null on Free. A `fair_use_reached` refusal from the AI route now carries `window` and `resetAt`, which the API document describes.

### Patch Changes

- Updated dependencies [70b83cd]
  - @initfinity/client@0.3.0
  - @initfinity/host-node@0.3.0
  - @initfinity/nodes-std@0.3.0
  - @initfinity/runtime@0.3.0
  - @initfinity/toolchain@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [8fc5244]
  - @initfinity/nodes-std@0.2.0
  - @initfinity/catalog@0.2.0
  - @initfinity/client@0.2.0
  - @initfinity/host-node@0.2.0
  - @initfinity/runtime@0.2.0
  - @initfinity/toolchain@0.2.0

## 0.1.2

### Patch Changes

- Publish every library from the release workflow, so npm trusted publishing is validated for each. No code changes.
- Updated dependencies
  - @initfinity/flow-schema@0.1.1
  - @initfinity/fdl@1.0.1
  - @initfinity/catalog@0.1.1
  - @initfinity/plugin-sdk@0.1.1
  - @initfinity/node-api@0.1.1
  - @initfinity/host-node@0.1.2
  - @initfinity/nodes-std@0.1.2
  - @initfinity/runtime@0.1.2
  - @initfinity/toolchain@0.1.2
  - @initfinity/client@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [94cdcc2]
  - @initfinity/runtime@0.1.1
  - @initfinity/host-node@0.1.1
  - @initfinity/nodes-std@0.1.1
  - @initfinity/toolchain@0.1.1
  - @initfinity/client@0.1.1
