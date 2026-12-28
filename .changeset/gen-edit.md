---
"@initfinity/cli": minor
---

`gen --edit` changes an existing flow from a description: `infy gen multiply.fdl --edit --prompt "add a third number"`. It shows the difference and any new access, and saves only when you agree (or pass `--yes`). It keeps the flow's id and layout, and it stops before sending a file that seems to hold a secret.

Commands that ask for confirmation, such as `runs prune`, `test --update`, and `eval --live`, now really ask in a terminal; before, they always took no for an answer. Nobody is asked with `--json`, in CI, or when `INITFINITY_NON_INTERACTIVE` is set.

`diff` now also reports changes to a flow's inputs, outputs, triggers, modules, MCP servers, description, and limits, and shows the settings of added nodes. Before, it called two flows identical when only those differed, and `flows diff` and `flows link` compared them the same way.
