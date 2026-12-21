# @initfinity/runtime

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
