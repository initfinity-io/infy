# @initfinity/catalog

## 0.4.0

### Minor Changes

- 585b57a: The node catalog lists the table nodes added in 0.6.0: `std.table.upsert`, `std.table.append`, and `std.table.find`, with their fields, ports, and descriptions in English and German. `std.http` describes its paging fields.

## 0.3.0

### Minor Changes

- a7583c1: The node catalog lists the standard nodes added in 0.5.0: `std.map`, `std.switch`, `std.stop`, `std.object.edit`, `std.array.merge`, `std.dataset.compare`, `std.xml.parse`, `std.xml.build`, `std.file.convert`, `std.file.extract`, `std.totp.generate`, `std.totp.verify`, and `std.graphql`, with their fields, ports, and descriptions in English and German. `std.array.filter` describes its version 2 conditions.
- bb1715a: Node.js 22.13 is now the oldest supported version, up from 22.0. It is the first Node 22 release where the built-in SQLite works without a flag. Node 24 and the standalone binaries are not affected.

## 0.2.0

### Minor Changes

- 8fc5244: `std.math` gains `floordiv` and the one-input operations `neg`, `abs`, `sqrt`, `floor`, `ceil`, `round`, and `log`. They ignore `b`, and `sqrt` of a negative number or `log` of zero or less fails the node with `domain-error`.

## 0.1.1

### Patch Changes

- Publish every library from the release workflow, so npm trusted publishing is validated for each. No code changes.
