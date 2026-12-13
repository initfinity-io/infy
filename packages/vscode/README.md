# Initfinity for VS Code

Automation you can see, run, and ship.

Language support for Initfinity flows (`.fdl`): syntax highlighting, diagnostics, completion, hover, formatting, quick fixes, and a graph view, powered by the Initfinity CLI. Initfinity is a local-first workspace for building, running, and shipping automations, visually or as code, by you or your AI agents.

## Features

- Diagnostics with quick fixes, completion for node types, fields, options, and ports, node snippets, and hover documentation.
- Go to node, find references, rename node, an outline, and formatting.
- A graph view ("Initfinity: Show Graph"; click a node to jump to it).
- CodeLens above flows and nodes: open in Initfinity, a plan summary, and reference counts (turn off with `initfinity.codeLens`).
- A read-only viewer for `.flob` files.

## Setup

The language features come from `initfinity lsp`, so install the CLI first:

```sh
npm install -g initfinity
```

The extension uses `node_modules/.bin/initfinity` from the workspace when it exists, otherwise `initfinity` on your PATH. Set `initfinity.path` to use another binary.

`initfinity.json` is validated and completed against the published schema. `.flow` JSON files get the same once your editor treats them as JSON: VS Code does not claim the `.flow` extension (Flow.js uses `.js.flow`), so add `"files.associations": { "*.flow": "json" }` to your settings.

Project settings live in `initfinity.json` (`rules`, `extraCatalogs`, ...). The language server restarts by itself when `initfinity.json` or the `initfinity.path` setting changes. Plugin catalogs listed under `extraCatalogs` are read at that point; if you edit a catalog file itself, run "Initfinity: Restart Language Server".

## Other editors

Any editor with a generic language server client can run `initfinity lsp` over stdio for `.fdl` files.

## Links

- [Source and issues](https://github.com/initfinity-io/infy)
- [Command-line reference](https://github.com/initfinity-io/infy/blob/main/docs/command-line.md)
- [Initfinity](https://initfinity.io)

The extension collects no telemetry. "Initfinity" and the logo are trademarks of Magos Holdings, LLC; see [TRADEMARK.md](https://github.com/initfinity-io/infy/blob/main/TRADEMARK.md).
