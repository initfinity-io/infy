---
'@initfinity/runtime': minor
'@initfinity/nodes-std': minor
'@initfinity/cli': minor
---

New `std.map` node: it runs an inline callee flow once for each item of a list (the callee takes `item` and `index` and returns `result`), with up to 16 items at once (`concurrency`, default 1), results in input order, and at most 1,000 items. `onError` is `fail` (the first failing item cancels the rest and fails the map with `map-failed`, IF2004, carrying the item's index) or `continue` (a failed item leaves `null` and an entry in `errors`). Items wait for a person and resume like any subflow. The runtime gains the scheduler support (`ResolvedType.map`, `Act.map`).

A node's `NodeError.data` now reaches error edges (up to 64 KB of JSON), and `std.stop` sends its input along as that data.
