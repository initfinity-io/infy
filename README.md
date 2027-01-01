# Initfinity CLI

Automation you can see, run, and ship.

Initfinity is a local-first workspace for building, running, and shipping automations, visually or as code, by you or your AI agents.

[![CI](https://github.com/initfinity-io/infy/actions/workflows/ci.yml/badge.svg)](https://github.com/initfinity-io/infy/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0%20%2B%20FSL--1.1--ALv2-blue)](#licenses)
[![M8ven Verified](https://m8ven.ai/badge/mcp/initfinity-io/infy?variant=verified)](https://m8ven.ai/mcp/initfinity-io/infy?s=readme)

A flow is a small text file. You or your coding agent can write one, check it, run it, and read back what each step did. No account, no telemetry.

Save this as `total.fdl`:

```fdl
#fdl 1
flow "Order total"
input prices=`{"type":"array","default":[12.5,30,7.25]}`
output message=`{"type":"string"}`
sum(std.code) inputs=`["prices:any"]` outputs=`["order:any"]` source=`return { order: { total: inputs.prices.reduce((a, b) => a + b, 0) } };`
say(std.text.template) template="The order comes to {{total}} dollars."

$input.prices -> sum.prices
sum.order -> say.values
say.out -> $output.message
```

Then run it, with Node.js 22.13 or later:

```console
$ npx -y initfinity run total.fdl --input '{"prices":[4,5]}'
succeeded: r-my9ej3oo
__input.prices = [4,5]
sum.order = {"total":9}
say.out = "The order comes to 9 dollars."
result.message = "The order comes to 9 dollars."
```

A flow starts with no access to the network or your files. If it needs a host, it has to say so, and you have to allow it with `--allow-net`.

## Install

```sh
npm install -g initfinity      # installs `initfinity` and the short alias `infy`
```

Or download a binary, which needs no Node.js, from the [releases page](https://github.com/initfinity-io/infy/releases). The [command-line guide](docs/command-line.md) continues from here with commands, tests, and permissions.

## Use it with a coding agent

### As an MCP server

[<img src="https://cursor.com/deeplink/mcp-install-dark.svg" alt="Add to Cursor" height="32">](https://cursor.com/en/install-mcp?name=initfinity&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImluaXRmaW5pdHkiLCJtY3AiXX0%3D) [<img src="https://img.shields.io/badge/VS_Code-Install_Server-0098FF" alt="Install in VS Code" height="28">](https://insiders.vscode.dev/redirect/mcp/install?name=initfinity&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22initfinity%22%2C%22mcp%22%5D%7D)

For any other client, add this to its MCP settings:

```json
{
  "mcpServers": {
    "initfinity": {
      "command": "npx",
      "args": ["-y", "initfinity", "mcp"]
    }
  }
}
```

By default the tools only read. To let the agent write flows and run them, add `"--tools", "local"` to `args`. A flow it runs starts with no access to the network or files. Only you can change that, for example by also adding `"--allow-net", "api.example.com"`; the agent cannot.

| Task | Tools |
| --- | --- |
| Check and preview flows | `check`, `explain`, `diff`, `plan`, `open` |
| Find nodes | `nodes_search`, `nodes_list`, `nodes_describe` |
| Read the docs | `docs_search`, `docs_get` |
| Use flows as tools | `tools_list`, `tools_schema` |
| Check custom node code | `pack_lint` |
| Look up commands and check the setup | `cli_search`, `schema`, `doctor` |
| Write flows (`--tools authoring` or `local`) | `new`, `format`, `convert` |
| Run and test flows (`--tools local`) | `run`, `test` |

`initfinity mcp --help` lists the other tool sets, including the ones that use your Initfinity account. To offer your own flows as tools, see [Flows as tools](docs/command-line.md#flows-as-tools).

### As a skill

```sh
npx skills add initfinity-io/infy
```

This installs [`skills/initfinity`](skills/initfinity/SKILL.md), which teaches an agent the flow format and the steps: write, check, run, and repair. With the command installed, `initfinity agent install` writes the same skill into a project, plus `AGENTS.md`.

### MCP directories

[![Initfinity on Glama](https://glama.ai/mcp/servers/initfinity-io/infy/badges/score.svg)](https://glama.ai/mcp/servers/initfinity-io/infy)
[![Initfinity MCP on mcprush](https://mcprush.com/badge/initfinity-mcp/score.svg)](https://mcprush.com/to/initfinity-mcp?ref=badge)

The [Glama listing](https://glama.ai/mcp/servers/initfinity-io/infy) shows each tool with its quality score, and lets you try the server online before you install it.

## About this repository

This repository holds the command line for [Initfinity](https://initfinity.io), the flow runtime, and the libraries. The [API reference](https://docs.initfinity.io) covers the TypeScript libraries. The [Initfinity docs](https://initfinity.io/docs) cover the app and the hosted service.

On npm, `initfinity` is the command and the `@initfinity/*` packages are libraries for people who build on the flow format or write node packs. You do not need the libraries to use the command.

The command makes a network request only when you ask for one: signing in, a hosted command, a node reaching an address you allowed, `infy doctor` checking for a newer version (skip with `--offline`), or a project that sets `"catalog": "latest"`.

Report problems and ideas in an issue, or send a pull request: pull requests are open. See [CONTRIBUTING.md](CONTRIBUTING.md), [GOVERNANCE.md](GOVERNANCE.md), the [roadmap](ROADMAP.md), [CLA.md](CLA.md), [SECURITY.md](SECURITY.md), and the [Code of Conduct](CODE_OF_CONDUCT.md).

## How the packages fit

An arrow means "depends on". The command line bundles the packages it depends on, so `npm install -g initfinity` needs none of them separately. The diagram leaves out a few links to keep it readable.

```mermaid
flowchart TD
  cli["initfinity (command line, language server, MCP)"]
  vscode["VS Code extension"] -. runs .-> cli
  cli --> toolchain & hostnode["host-node"] & nodesstd["nodes-std"] & fdl & plugin["plugin-sdk"] & client & catalog
  toolchain --> runtime
  hostnode --> runtime
  nodesstd --> runtime
  runtime --> nodeapi["node-api"]
  runtime --> schema["flow-schema"]
  fdl --> schema
  sdk --> schema
```

| Path | npm | License | What it is |
| --- | --- | --- | --- |
| `packages/cli` | `initfinity` | see below | The CLI, language server and MCP server |
| `packages/fdl` | `@initfinity/fdl` | Apache-2.0 | FDL and FLOB reader and writer |
| `packages/flow-schema` | `@initfinity/flow-schema` | Apache-2.0 | The flow format, its types and validation |
| `packages/node-api` | `@initfinity/node-api` | Apache-2.0 | Node and pack definitions |
| `packages/catalog` | `@initfinity/catalog` | Apache-2.0 (data: see below) | The node catalog (metadata only, no node code) |
| `packages/plugin-sdk` | `@initfinity/plugin-sdk` | Apache-2.0 | Types and helpers for plugins |
| `packages/sdk` | `@initfinity/sdk` | Apache-2.0 | Flow builder |
| `packages/client` | `@initfinity/client` | Apache-2.0 | Typed client for the cloud API |
| `packages/vscode` | | Apache-2.0 | VS Code extension for `.fdl` files |
| `packages/runtime` | `@initfinity/runtime` | FSL-1.1-ALv2 | Compiler and flow runtime |
| `packages/host-node` | `@initfinity/host-node` | FSL-1.1-ALv2 | Runs flows on Node |
| `packages/nodes-std` | `@initfinity/nodes-std` | FSL-1.1-ALv2 | The standard nodes |
| `packages/toolchain` | `@initfinity/toolchain` | FSL-1.1-ALv2 | Testing, diffing, and build tools |
| `examples` | | Apache-2.0 | Example flows |
| `scripts/release` | | Apache-2.0 | Build, signing and publishing scripts used by the release workflow |

## Supported runtimes

| Runtime | Status |
| --- | --- |
| Node.js 22 and 24 | Supported, from 22.13. CI runs the tests on both, on Linux and Windows. Later versions are expected to work and are added to CI when they become current. |
| Standalone binaries | Supported on Linux (x64, arm64), macOS (x64, arm64), and Windows (x64). They are built with Bun, pinned in the release workflow, and need no Node.js. Each release smoke-tests the Linux and Windows binaries; the macOS binaries are built but not run in CI. |
| Bun and Deno, running the libraries | Not tested, so not supported. |
| Browsers | Not supported. The engine and the CLI use Node.js modules. |

A Node version is dropped only in a minor release, with a note in the changelog. The details are in [docs/versioning.md](docs/versioning.md#supported-node-versions).

## Releases

Every release is built here from this source by `.github/workflows/release.yml`. npm packages published by it carry a provenance attestation. Binaries are listed in `checksums.txt`, which is signed with minisign; `initfinity self-update` verifies that signature before replacing itself. The public key is in `packages/cli/src/release-keys.ts`.

## Licenses

Each package carries its own `LICENSE` and `NOTICE`. Most are Apache-2.0. The runtime, Node host, standard nodes and toolchain are under the Functional Source License (FSL-1.1-ALv2), which is source-available rather than open source; each version becomes Apache-2.0 two years after it is released. The `initfinity` package and binaries contain both, so their license is `Apache-2.0 AND FSL-1.1-ALv2`. The generated catalog data is licensed under the Initfinity Catalog Data License (`packages/catalog/DATA-LICENSE`). No license here covers the Initfinity name or logo; see [TRADEMARK.md](TRADEMARK.md).
