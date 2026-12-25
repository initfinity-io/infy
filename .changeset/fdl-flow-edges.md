---
'@initfinity/fdl': patch
---

FDL reads and writes edges from `$input.<name>` and to `$output.<name>`. Before, it left them out with a warning, so a flow with inputs could not be written in FDL.
