---
'@initfinity/nodes-std': minor
'@initfinity/catalog': minor
---

`std.math` gains `floordiv` and the one-input operations `neg`, `abs`, `sqrt`, `floor`, `ceil`, `round`, and `log`. They ignore `b`, and `sqrt` of a negative number or `log` of zero or less fails the node with `domain-error`.
