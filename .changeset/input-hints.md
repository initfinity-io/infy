---
'@initfinity/runtime': patch
'@initfinity/toolchain': patch
---

A keyword that starts with `x-` in the schema of an input or output is a hint, for example for a form that shows it. It gives no IF1409 warning, and changing one is not a breaking change for `infy check --against`.
