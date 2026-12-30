// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

/**
 * What an agent reads when it picks a tool: a title, then what the tool does, when to use it or a neighbor instead, and
 * what a caller cannot learn from the schema. Terminal help stays in each command's `summary` and `description`,
 * because a person who already typed the command needs different words. Every tool in the `read`, `authoring`, and `local`
 * profiles needs an entry; `mcp-text.test.ts` checks that, and that each tool named in backquotes exists.
 */
export interface ToolText {
  title: string;
  description: string;
}

/** Keyed by tool name (the command's words joined with `_`). */
export const TOOL_TEXT: Readonly<Record<string, ToolText>> = {
  check: {
    title: 'Check flow files',
    description:
      'Validate flow files: syntax, node types, ports, value types, and wiring. Use it after every edit to a flow and fix findings until `summary.errors` is 0; look up a code you do not know with `explain`. Findings are a normal result, not a tool error, and each has a severity, code, message, line, and column. This does not run the flow; to see execution order and required permissions, use `plan`. A folder is searched for .fdl, .flow, and .flob files; name a .json flow directly.',
  },
  cli_search: {
    title: 'Find a terminal command',
    description:
      'Find which `initfinity` terminal command does a task, such as running a flow or setting up git hooks. Use it when no tool on this server fits, then give the command to the user or run it in a shell. Matches are ranked, each with an example command line. For flow syntax or error codes use `docs_search`; for node types use `nodes_search`.',
  },
  convert: {
    title: 'Convert a flow file',
    description:
      'Convert one flow between FDL (readable text), JSON, and FLOB (compact binary) without changing what it does. Leave out `out` to get the converted text back and write nothing; with `out`, the file is written and an existing one is replaced. FLOB is binary, so it needs `out`. Without `to`, the format comes from the extension of `out`; with neither, FDL becomes JSON and anything else becomes FDL. To tidy a file and keep its format, use `format`.',
  },
  diff: {
    title: 'Compare two flows',
    description:
      'Compare two flow files by meaning: nodes, fields, edges, and flow settings added, removed, or changed. Use it to review an edit or to confirm that a rewrite changed nothing (`identical` is true). Line order, formatting, and node positions are ignored, and the files may be in different formats (FDL, JSON, or FLOB). Both must be local files; to compare with a Git revision, save that version to a file first.',
  },
  docs_get: {
    title: 'Read a documentation page',
    description:
      'Return the full text of one documentation page by its slug. Read `fdl` before writing a flow for the first time: it holds the whole syntax with examples. Get other slugs from `docs_search`; an unknown slug is an error. For a single diagnostic code, `explain` is shorter.',
  },
  docs_llms: {
    title: 'List all documentation pages',
    description:
      'List every documentation page with its slug and title, as llms.txt. Use it to see what is covered, or when `docs_search` finds nothing useful. With `full`, it returns the text of every page, which is long and may be cut to fit; read single pages with `docs_get` instead.',
  },
  docs_search: {
    title: 'Search the documentation',
    description:
      'Search the documentation: FDL syntax, commands, exit codes, and error and diagnostic codes. Use it for "how do I" questions, then read a whole page with `docs_get`. Returns ranked slugs with short excerpts. The documentation is built in, so this works offline and matches the installed version. To find a node type use `nodes_search`; it is not part of the documentation.',
  },
  doctor: {
    title: 'Diagnose the setup',
    description:
      'Check the installation and the project setup: the version, Node.js, the node catalog, and `initfinity.json`. Use it when tools fail in ways the flow does not explain, or when a node type you expect is missing. Each check is ok, warn, or fail with a detail that often names the fix; nothing is changed. For problems inside a flow, use `check`.',
  },
  explain: {
    title: 'Explain a diagnostic code',
    description:
      'Explain one diagnostic code from `check` or a run, such as IF1006 or edge-missing-node: what it means, why it happens, how to fix it, and often an example. Use it when the message itself is not enough. An unknown code is an error. For error codes in capitals, such as FDL_PARSE, read the `errors` page with `docs_get`.',
  },
  format: {
    title: 'Format FDL files',
    description:
      'Rewrite FDL files in the standard layout without changing what the flows do. Files are replaced in place, and leaving out `paths` formats every FDL file in the project, so name the files you mean. Set `check` to see which files would change and write nothing. Files with syntax errors are left alone; find those with `check`. To change the file type, use `convert`.',
  },
  new: {
    title: 'Create a flow file',
    description:
      'Create a flow file from a template. Use it to start a flow with valid syntax, then edit the file and run `check`. Templates: blank, hello, http-fetch, llm-summarize, mcp-tool, and approval-gate. The file goes to flows/<name>.fdl unless `out` says otherwise, and missing folders are created. An existing file is an error unless `force` is true, which replaces it.',
  },
  nodes_describe: {
    title: 'Describe a node type',
    description:
      'Show everything needed to use one node type: its fields with defaults, its input and output ports, the credentials and permissions it needs, and an example FDL line. Use it before writing a node, so field and port names are not guessed. It needs the exact type id, such as `std.http`; find one with `nodes_search`. If `details.needs` lists `net`, the node line must also declare its hosts, for example $needs=`{"net":["api.example.com"]}`, or the run is refused.',
  },
  nodes_list: {
    title: 'List node types',
    description:
      'List every node type a flow can use here, with a one-line description each. Use it to survey what exists, or narrow it by category or by where a node runs. The full list is long, so when you know what you need, use `nodes_search`. It covers the standard nodes and the plugins of this project, not nodes that exist only in the web app.',
  },
  nodes_search: {
    title: 'Search node types',
    description:
      'Find node types by what they do, such as "http", "csv", or "approve". Use it to choose the node for each step of a flow, then read its fields and ports with `nodes_describe`. Every word must match, so search with one or two words and try a synonym when nothing is found. There are no nodes for most named services; call their APIs with `std.http`.',
  },
  open: {
    title: 'Make a web editor link',
    description:
      'Make a link that opens a flow in the Initfinity visual editor. Use it when the user wants to see or edit the flow as a graph, and give them the `url`; this does not start a browser. The link holds the whole flow, so nothing is uploaded, but anyone who has the link can read the flow. A flow too large for a link is an error that says what to do instead.',
  },
  pack_lint: {
    title: 'Lint node source code',
    description:
      'Check the JavaScript or TypeScript source of custom nodes for state kept at module level, which leaks between runs (code IF1404). Use it only when writing a node pack. It reads the source and does not execute it. To check flow files, use `check`.',
  },
  plan: {
    title: 'Preview how a flow runs',
    description:
      'Show how one flow would run, without running it: execution order, parallel groups, triggers, loops, unconnected inputs, and the credentials, permissions, and hosts it asks for. Use it once `check` passes, to confirm the wiring and to tell the user what to allow before they run the flow. Nothing executes and no request is sent. Problems that stop the flow from compiling are listed in `diagnostics`.',
  },
  run: {
    title: 'Run a flow',
    description:
      'Run one flow on this machine and return what it produced: `result` holds the declared outputs, `outputs` the last value of every port, and `trace` each step. Use it once `check` passes, to see whether the flow does what the user asked, then repair the flow and run it again. Pass flow inputs as a JSON object in `input`. The flow can reach only the hosts and files the user allowed when starting this server; `permission-needed` means it wants more, so tell the user what and why. `suspended` means it waits for a person: get the answer from the user, never decide it yourself. To see what a flow would touch without running it, use `plan`.',
  },
  schema: {
    title: 'Get a command schema',
    description:
      'Return the JSON Schemas for the input and output of one `initfinity` command, with its error codes and the account scopes it needs. Use it before scripting a command in a shell and parsing its JSON output; find the command with `cli_search`. The tools on this server already carry their own schemas. For the schema of a flow used as a tool, use `tools_schema`.',
  },
  test: {
    title: 'Test a flow against a recording',
    description:
      'Replay the recorded run of a flow and compare the outputs and steps, with no network and no side effects. Use it after changing a flow that has a recording, to see what else changed; `firstDifference` says where. With `record`, it stores a new recording beside the flow as <name>.test.json. With `update` and `yes`, it replaces the recording, so ask the user first. A flow that needs the network cannot be recorded here. To see the outputs themselves, use `run`.',
  },
  tools_list: {
    title: 'List flows usable as tools',
    description:
      'List the flows in this project that an agent can call as tools, with the permissions and hosts each one needs. Use it to see what `initfinity mcp serve` would offer, or why a flow is missing: `skipped` gives the reason. A flow qualifies when it sets `tool: true` and declares inputs or outputs. These flows are not tools on this server.',
  },
  tools_schema: {
    title: 'Get the tool definition of a flow',
    description:
      'Return the definition an agent would see for one flow used as a tool: its name, description, and input and output JSON Schemas. Use it to check that a flow explains itself well before serving it. Take the name from `tools_list`; a flow that does not qualify is an error. For the schema of a terminal command, use `schema`.',
  },
  version: {
    title: 'Get the installed version',
    description:
      'Return the installed Initfinity version, and the Node.js version with `verbose`. Use it for a bug report or to compare with the documentation. It does not look for updates. To find out why something is broken, use `doctor`, which includes the version.',
  },
};

/**
 * Options that do nothing here, left out of the schema an agent sees: the offline tools have no network and cannot
 * start a browser, and a cloud tool must not be pointed at another server.
 */
export const DROPPED_OPTIONS: Readonly<Record<string, readonly string[]>> = {
  open: ['print-url'],
  doctor: ['offline'],
};
