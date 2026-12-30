---
'@initfinity/cli': minor
'@initfinity/host-node': minor
---

Agents can now run what they write.

- `initfinity mcp --tools local` adds `run` and `test` to the authoring tools. A flow the agent runs reaches only what you allow when you start the server, with `--allow-net`, `--allow-fs`, `--allow-mcp`, or `--allow-llm`. **Changed:** tools of `--tools all` no longer accept those permissions as arguments; pass them to `initfinity mcp` instead.
- `check` warns when a node calls a host the flow does not declare (`host-not-declared`). With `--strict`, such a flow now fails the check. A refused run names the line to add, and the example from `nodes describe` includes it.
- The agent skill and `AGENTS.md` text teach the whole loop: write, check, run, read the result, and repair. The skill is also in the repository, for `npx skills add initfinity-io/infy`.
- Requests that set no `User-Agent` now send one, so services that require it, such as the GitHub API, work.
- `initfinity nodes` and other half-typed commands list what may follow, and the columns of `--help` line up.
