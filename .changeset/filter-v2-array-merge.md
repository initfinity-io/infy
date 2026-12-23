---
'@initfinity/nodes-std': minor
---

`std.array.filter` is now version 2: it takes a list of `conditions` (each tests a field with any Switch operator) combined by `match` of `all` or `any`. With no conditions it behaves as before, and version 1 flows migrate unchanged. New `std.array.merge` combines two lists by `append`, `position`, `key` (`inner`, `left`, or `outer` join), or `cross`, capped at 10,000 items.
