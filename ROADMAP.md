# Roadmap

This is the direction, not a promise of dates. Plans change; the issue tracker and the release notes are the record of what shipped. To propose something, open an issue (or an [RFC](RFC-PROCESS.md) for a contract).

## Where we are

Version 0.1: the command line (`initfinity` and the alias `infy`), the language server and MCP server, the flow runtime, the standard nodes, and the TypeScript libraries are published from this repository, with a VS Code extension for FDL files.

## Toward 1.0

| Stage | Focus |
|---|---|
| **0.1** | Public release. The libraries and the command line are usable, and the formats are documented. Minor versions may contain breaking changes, and the changelog says so. |
| **0.2 to 0.9** | Harden what exists: more tests and examples, a published API reference, better diagnostics and error messages, support for more platforms and runtimes once each has a test job, and what contributors and users ask for. Breaking changes follow the [RFC process](RFC-PROCESS.md) and a deprecation window. |
| **1.0** | Stable contracts. Semantic versioning with no breaking change in a minor release, a documented support policy for Node versions, and API snapshots that CI enforces. |

Likely next steps, in no particular order: Bun and Deno checks for the pure packages (`fdl`, `flow-schema`, `catalog`), more of the standard node catalog, more editor support, and clearer migration guides between format versions.

## Stability promise

| Package | Promise today |
|---|---|
| `fdl` (1.0.0) | The FDL 1 and FLOB 1 formats are stable. A valid file stays valid; changes are additive within the major version. |
| `flow-schema`, `node-api`, `plugin-sdk`, `catalog` | Contracts. Breaking changes need an RFC, a deprecation window of two minor releases or six months, and are listed in the changelog. Below 1.0, a minor version may break; we will say so. |
| `sdk`, `client` | Public API recorded in `etc/*.api.json`. Below 1.0, a minor version may break. |
| `runtime`, `nodes-std`, `host-node`, `toolchain` | Source-available under the FSL. Internals can change in any release. Anything exported is recorded in the API snapshot, and changes to it are called out. |
| `initfinity` (the command line) | Command names, flags, and the `--json` output are intended to be stable; changes are in the changelog. |
| VS Code extension | Versioned separately; see [docs/versioning.md](docs/versioning.md). |

The [license pledge](LICENSE-PLEDGE.md) says how we intend to treat the licenses.
