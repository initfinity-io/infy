---
'@initfinity/runtime': minor
'@initfinity/host-node': minor
'@initfinity/nodes-std': minor
'@initfinity/cli': minor
---

Three standard nodes use a table in a SQLite file as a store. `std.table.upsert` adds rows and updates the ones whose key exists, and says which rows were new or changed. To mirror a source, its `missing` setting can also date or delete the stored rows that the source no longer has; a call with no rows never removes any. `std.table.append` always adds rows. `std.table.find` reads rows by matching values, conditions, sort order, and limit. They need `--allow-fs` for the file. Rows are written in one transaction, new fields become columns unless `newColumns` says otherwise, and what `std.table.find` returns is tainted, so it asks before it reaches a gated sink. Hosts supply a SQLite engine through the new `tables` option.
