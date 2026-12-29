---
"@initfinity/cli": patch
---

The tools of `initfinity mcp` now tell an agent when to use each one, which tool to use instead, and what to expect back, and they carry titles. Tools that need the network and could only fail there are gone: `plugin_status` and `plugin_terms` from the default set, and `deploy`, `plugin_publish`, and `plugin_withdraw` from `--tools all`. Use those commands in a terminal.
