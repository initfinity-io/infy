---
'@initfinity/nodes-std': minor
---

Add `std.file.convert` and `std.file.extract`. Convert makes a file (name, type, size, base64 bytes) from rows, JSON, or text as CSV, JSON, NDJSON, or text, with an option to defuse spreadsheet formulas. Extract reads one back (or plain base64 text) into rows, JSON, lines, or text. CSV follows RFC 4180, including quoted line breaks.
