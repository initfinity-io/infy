# @initfinity/nodes-std

## 0.10.1

### Patch Changes

- @initfinity/runtime@0.10.1

## 0.10.0

### Patch Changes

- @initfinity/runtime@0.10.0

## 0.9.0

### Patch Changes

- @initfinity/runtime@0.9.0

## 0.8.1

### Patch Changes

- @initfinity/runtime@0.8.1

## 0.8.0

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

- bb1715a: `std.http` can read a list that comes in pages. Set `paging` to `link` (the `Link` header), `next` (an address or cursor in the reply), or `page` (a page number), and `items` gives the rows of all pages in one list. It gives all of them or fails: a page that fails, more than `maxPages` pages, or more than 10,000 rows is an error, and the next page must have the same origin as the first. A flow that does not set `paging` works as before.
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

### Minor Changes

- 23a95e4: Add `std.file.convert` and `std.file.extract`. Convert makes a file (name, type, size, base64 bytes) from rows, JSON, or text as CSV, JSON, NDJSON, or text, with an option to defuse spreadsheet formulas. Extract reads one back (or plain base64 text) into rows, JSON, lines, or text. CSV follows RFC 4180, including quoted line breaks.
- 23a95e4: `std.array.filter` is now version 2: it takes a list of `conditions` (each tests a field with any Switch operator) combined by `match` of `all` or `any`. With no conditions it behaves as before, and version 1 flows migrate unchanged. New `std.array.merge` combines two lists by `append`, `position`, `key` (`inner`, `left`, or `outer` join), or `cross`, capped at 10,000 items.
- 23a95e4: New node: `std.graphql` sends a query with variables to a GraphQL endpoint and gives back `data` and `errors`. A server reports a failed query with status 200 and an `errors` list, so the node fails on that list by default and carries it on the error edge; set `onErrors` to `output` to keep partial data.
- 23a95e4: New `std.map` node: it runs an inline callee flow once for each item of a list (the callee takes `item` and `index` and returns `result`), with up to 16 items at once (`concurrency`, default 1), results in input order, and at most 1,000 items. `onError` is `fail` (the first failing item cancels the rest and fails the map with `map-failed`, IF2004, carrying the item's index) or `continue` (a failed item leaves `null` and an entry in `errors`). Items wait for a person and resume like any subflow. The runtime gains the scheduler support (`ResolvedType.map`, `Act.map`).
  
  A node's `NodeError.data` now reaches error edges (up to 64 KB of JSON), and `std.stop` sends its input along as that data.
- 23a95e4: Add three standard nodes: `std.switch` routes a value to one named output per rule (first match or every match, with a fallback) and offers `contains`, `startsWith`, `endsWith`, and `matches` tests as well as the comparisons `std.if` has; `std.object.edit` sets, removes, renames, and keeps paths of an object in order; `std.stop` fails a run with a chosen code and message, which an error edge can catch. `std.if` now shares its tests with `std.switch`; its behavior is unchanged.
- 23a95e4: New nodes: `std.xml.parse` and `std.xml.build` (XML and JSON in both directions; attributes are `@name` keys, mixed text is `#text`, a repeated element becomes a list; a document type declaration and any entity beyond the five predefined ones are refused, with limits on depth, size, and element count), `std.totp.generate` and `std.totp.verify` (RFC 6238 one-time codes with SHA-1, SHA-256, or SHA-512 and a base32 secret from a credential), and `std.dataset.compare` (sorts two lists into only-in-A, only-in-B, same, and different by a key, naming the fields that differ).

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

### Minor Changes

- 8fc5244: `std.math` gains `floordiv` and the one-input operations `neg`, `abs`, `sqrt`, `floor`, `ceil`, `round`, and `log`. They ignore `b`, and `sqrt` of a negative number or `log` of zero or less fails the node with `domain-error`.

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
