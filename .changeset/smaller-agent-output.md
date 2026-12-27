---
'@initfinity/cli': minor
---

`infy tools call` prints only what the flow declares, which costs an agent far fewer tokens. **Breaking:** `outputs` and `trace` are left out of a call that succeeded. Add `--trace` to get them back. A run that failed, was refused, or is waiting still has both, and `infy run` is unchanged.

The instructions `infy agent install` writes now use `--text` to look up nodes, which is about half the size of the JSON. Text that comes from a plugin is marked as such in that form too. Run `infy agent install --update` to refresh a project.
