---
'@initfinity/nodes-std': minor
---

Add three standard nodes: `std.switch` routes a value to one named output per rule (first match or every match, with a fallback) and offers `contains`, `startsWith`, `endsWith`, and `matches` tests as well as the comparisons `std.if` has; `std.object.edit` sets, removes, renames, and keeps paths of an object in order; `std.stop` fails a run with a chosen code and message, which an error edge can catch. `std.if` now shares its tests with `std.switch`; its behavior is unchanged.
