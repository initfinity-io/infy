# Command line and open engine

The `initfinity` command (short name `infy`) checks, runs and tests flows on your own machine, with no account and no network unless a flow asks for it. It is built on an open flow engine, so a flow that runs here behaves the same way when it is hosted.

## Install

```text
npm install -g initfinity
infy version
```

Downloadable binaries and checksums are on the [releases page](https://github.com/initfinity-io/infy/releases).

## Your first flow

Save this as `sum.fdl`. It adds two constants.

```fdl
#fdl 1
flow "Sum" id=sum
a(std.const) value=2
b(std.const) value=3
s(std.math) op=add

a.out -> s.a
b.out -> s.b
```

Then check it and run it:

```text
infy check sum.fdl
infy run sum.fdl
```

`check` reports problems with a code such as `IF1001`; `infy explain IF1001` says what the code means and how to fix it. `run` prints the outputs and exits 0 when the flow succeeds.

## What it can do

- **Write with AI:** `infy gen` writes a flow from a description, using the AI you already have; see [Writing a flow with AI](#writing-a-flow-with-ai).
- **Check and run:** `infy check`, `infy run`, `infy plan` (the order nodes will run in).
- **Develop:** `infy dev` re-checks a flow on every save and serves a local page to fire its triggers, including cron triggers, and answer approvals.
- **Test:** `infy test` records a run and replays it; `infy eval` scores a flow against a file of cases.
- **Give flows to an AI agent:** `infy mcp serve` offers your flows as MCP tools; see [Flows as tools](#flows-as-tools).
- **Run in the cloud:** `infy flows push` uploads a flow, and `infy flows enable` or `disable` switches it on or off.
- **Move flows between formats:** `infy convert` converts a flow between FDL (text), JSON, and FLOB (binary).
- **Edit visually:** `infy open` opens a flow in the web editor.
- **Ship:** `infy bundle` packs a flow with its permission declaration, and `infy deploy` sends it to a hosted endpoint. The owner approves what the flow may do before its triggers start.

## Writing a flow with AI

```text
infy gen multiply.fdl --prompt "multiply two numbers"
infy gen report.fdl --prompt - < request.md
infy gen multiply.fdl --edit --prompt "add a third number"
```

`gen` asks a model for the flow, checks it the way `infy check` does, and sends any errors back up to twice. It saves the file only when the flow is valid. Valid does not mean correct, so read the flow before you run it.

`--edit` changes a flow you already have. It shows what would change, points out any new host, permission, credential, or MCP server, and saves only when you say yes. Without a terminal to ask in, it stops unless you pass `--yes`. The flow keeps its id and the positions of its nodes. The file is sent to the AI, so `gen` first looks for anything that seems to be a password or key and stops if it finds one; `--allow-secrets` sends it anyway. That check can miss a secret, so keep them in stored credentials.

`--verify` runs the flow on an example before saving it. If the result is wrong, the model gets one more try, and if it is still wrong nothing is saved and the exit code is 3. Give your own example when you can:

```text
infy gen product.fdl --prompt "multiply a and b" --input '{"a":6,"b":7}' --expect '{"product":42}'
```

Without `--expect` the model writes the example. That catches slips, but the example can share the flow's mistake, so `gen` always says whose example it was and shows the values. The trial run has no network, files, credentials, or models, and at most 10 seconds. A flow that needs more is saved as `not verified`, with the reason. The example and the values the flow gave go to the AI.

It uses the first of these that is set up, and says which:

1. A program on this machine: `INFY_LLM_COMMAND`. See [Using a program as the AI](#using-a-program-as-the-ai).
2. Your own model server: `INFY_LLM_BASE_URL` and `INFY_LLM_MODEL`, with `INFY_LLM_KEY` if it needs a key. This includes a local one such as Ollama. For Anthropic, `INFY_LLM_PROVIDER=anthropic` with a model and a key is enough.
3. Your signed-in Initfinity account, if you approved the `ai:use` scope (`infy login --scope ai:use`). This counts toward your plan's AI allowance.
4. A provider key: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, or `OPENROUTER_API_KEY`. If more than one is set, `gen` stops and asks. Set `INFY_LLM_PROVIDER` to `anthropic`, `openai`, `gemini`, or `openrouter` to choose; that also puts the key ahead of your account.

A local server needs a context length of at least 12,000 tokens. Ollama's default can be smaller, and it then drops part of the request without an error; start it with `OLLAMA_CONTEXT_LENGTH=12000` or more. `gen` warns when it sees this. Small local models often need the repairs, or fail.

`--model` picks another model. These settings are read from the environment only, never from a file in the project.

### Using a program as the AI

`INFY_LLM_COMMAND` names a program that answers prompts, such as a script of yours or an AI command-line tool you already use. `gen` starts it, writes the prompt to its standard input, and reads the reply from its standard output:

```sh
export INFY_LLM_COMMAND='/home/me/bin/ask-my-model --quiet'
```

- The program starts without a shell, in an empty temporary folder. Quotes work; variables, pipes, and aliases do not. Give a full path or a name on your `PATH`. On Windows, name an `.exe`, not a `.cmd` file; for a tool installed with npm, give `node` and the full path of its script.
- It gets your environment, except variables that start with `INFY_` or `INITFINITY_`. It has 10 minutes to answer.
- Name the model in the command. `--model` and the other `INFY_LLM_*` settings do not combine with it.
- If the program is an agent that can run commands or edit files, turn those abilities off with its own options. It has your permissions, and with `--edit` it reads the text of the flow, which could hold instructions someone else wrote.
- Check that the terms of the tool and of the service behind it allow this use.

Only `gen` uses this setting. `infy run` ignores it.

## Permissions

A flow runs with nothing granted. If a node needs the network or files, the run stops with exit code 13 and says what is missing. Grant it on purpose with options such as `--allow-net api.example.com` or `--allow-fs ./data`.

A node that calls the network must also name the host in the flow, so a reader can see where the flow connects:

```fdl
#fdl 1
flow "Fetch"
get(std.http) url="https://api.example.com/v1" $needs=`{"net":["api.example.com"]}`
```

`infy check` warns with `host-not-declared` when that line is missing. Such a run is refused even with `--allow-net`.

## Working with a coding agent

`infy mcp` runs an MCP server over stdio with tools to search nodes, read the docs, and check and plan flows. `--tools` chooses what it offers:

- `read` (the default) changes nothing.
- `authoring` adds `new`, `format`, and `convert`.
- `local` also adds `run` and `test`, so the agent can try what it wrote.
- `all` adds the other local commands. The `cloud-*` sets use your account; `infy mcp --help` describes them.

A flow that the agent runs may reach only what you allowed when you started the server, with the same options as `infy run`:

```text
infy mcp --tools local --allow-net api.example.com
```

The agent cannot widen this: the tools have no option for it, and refuse one. Each run stops after 50 seconds. A flow that waits for a person returns `suspended`, and the agent can pass on an answer; the server cannot tell who wrote it, so set your agent to ask you before it uses `run` if an approval must come from you.

`infy agent install` writes instructions for agents into a project: a section in `AGENTS.md`, and a skill. `npx skills add initfinity-io/infy` installs the same skill without the command.

## Flows as tools

An AI agent can call a flow as a tool. Mark the flow with `tool=true`, describe it, declare what it takes and returns, and wire those to `$input` and `$output`:

```text
#fdl 1
flow "Add numbers" description="Adds two numbers." tool=true
input a=`{"type":"number","required":true}`
input b=`{"type":"number","default":10}`
output sum=`{"type":"number"}`
s(std.math) op=add

$input.a -> s.a
$input.b -> s.b
s.out -> $output.sum
```

```text
infy tools list
infy tools call add_numbers --input '{"a": 1}'
infy mcp serve
```

`infy tools call` prints the outputs the flow declares. Add `--trace` to also see the value of every port and the trace.

`infy mcp serve` speaks MCP over stdio, so add it to your agent as a server that runs `infy mcp serve <file or folder>`. Only flows marked as tools are offered, and only with the permissions you give at the start, with the same options as `infy run`. Flows are read once, so restart the server after an edit.

When a flow waits for a person, the agent gets the prompt and a `resume` tool to pass on the answer. The server cannot tell who wrote that answer. If an approval must come from you, set your agent to ask before it uses `resume`.

## What is open

The command line's own code, the FDL parser, the flow schema, the node API, the catalog code, the plugin SDK, the SDK, the client and the VS Code extension are under Apache-2.0. The engine packages (runtime, standard nodes, local host and toolchain) use the Functional Source License and turn into Apache-2.0 two years after each release. The installed `initfinity` package and the binaries contain both. The hosted Initfinity service is not open source.

## Privacy

The command line sends nothing anywhere on its own: no usage statistics, no crash reports. It makes a network request only when you ask for one:

- signing in, and commands that work with your hosted account;
- `infy deploy`, `infy catalog update` and `infy self-update`;
- `infy gen`, which sends your request and the list of standard nodes to the AI it names, plus the flow itself with `--edit` and the example and its results with `--verify`, and no other file;
- a node that calls an address or server you allowed, and model calls you set up (`--allow-llm`, or `infy eval` with a model judge);
- `infy doctor`, which checks for a newer version unless you pass `--offline`;
- a project that sets `"catalog": "latest"` in `initfinity.json`, which refreshes the node catalog at most once a day.
