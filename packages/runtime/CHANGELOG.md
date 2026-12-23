# @initfinity/runtime

## 0.5.0

### Minor Changes

- 23a95e4: New `std.map` node: it runs an inline callee flow once for each item of a list (the callee takes `item` and `index` and returns `result`), with up to 16 items at once (`concurrency`, default 1), results in input order, and at most 1,000 items. `onError` is `fail` (the first failing item cancels the rest and fails the map with `map-failed`, IF2004, carrying the item's index) or `continue` (a failed item leaves `null` and an entry in `errors`). Items wait for a person and resume like any subflow. The runtime gains the scheduler support (`ResolvedType.map`, `Act.map`).
  
  A node's `NodeError.data` now reaches error edges (up to 64 KB of JSON), and `std.stop` sends its input along as that data.

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

## 0.2.0

No changes in this release.

## 0.1.2

### Patch Changes

- Updated dependencies
  - @initfinity/flow-schema@0.1.1
  - @initfinity/node-api@0.1.1

## 0.1.1

### Patch Changes

- 94cdcc2: Fix a run that resumes after an approval timeout has passed starting the node on the timeout path twice. The node's handler ran two times and its output was logged twice, the second after the run had finished.
