# @initfinity/host-node

## 0.8.1

### Patch Changes

- d3d7523: Update the MCP SDK to 1.32.3.
- @initfinity/runtime@0.8.1

## 0.8.0

### Minor Changes

- 6f04be7: `openAiCompatible` takes `extraBody`, extra fields to send with every request to a server that reads more than the standard ones. A standard field always wins.

### Patch Changes

- @initfinity/runtime@0.8.0

## 0.7.0

### Patch Changes

- @initfinity/runtime@0.7.0

## 0.6.1

### Patch Changes

- @initfinity/runtime@0.6.1

## 0.6.0

### Minor Changes

- bb1715a: Node.js 22.13 is now the oldest supported version, up from 22.0. It is the first Node 22 release where the built-in SQLite works without a flag. Node 24 and the standalone binaries are not affected.
- bb1715a: Three standard nodes use a table in a SQLite file as a store. `std.table.upsert` adds rows and updates the ones whose key exists, and says which rows were new or changed. To mirror a source, its `missing` setting can also date or delete the stored rows that the source no longer has; a call with no rows never removes any. `std.table.append` always adds rows. `std.table.find` reads rows by matching values, conditions, sort order, and limit. They need `--allow-fs` for the file. Rows are written in one transaction, new fields become columns unless `newColumns` says otherwise, and what `std.table.find` returns is tainted, so it asks before it reaches a gated sink. Hosts supply a SQLite engine through the new `tables` option.

### Patch Changes

- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
- Updated dependencies [bb1715a]
  - @initfinity/flow-schema@0.2.0
  - @initfinity/runtime@0.6.0
  - @initfinity/node-api@0.2.0

## 0.5.0

### Patch Changes

- Updated dependencies [23a95e4]
  - @initfinity/runtime@0.5.0

## 0.4.0

### Patch Changes

- @initfinity/runtime@0.4.0

## 0.3.0

### Patch Changes

- @initfinity/runtime@0.3.0

## 0.2.0

### Patch Changes

- @initfinity/runtime@0.2.0

## 0.1.2

### Patch Changes

- Updated dependencies
  - @initfinity/flow-schema@0.1.1
  - @initfinity/node-api@0.1.1
  - @initfinity/runtime@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [94cdcc2]
  - @initfinity/runtime@0.1.1
