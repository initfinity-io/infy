---
'@initfinity/nodes-std': minor
---

New nodes: `std.xml.parse` and `std.xml.build` (XML and JSON in both directions; attributes are `@name` keys, mixed text is `#text`, a repeated element becomes a list; a document type declaration and any entity beyond the five predefined ones are refused, with limits on depth, size, and element count), `std.totp.generate` and `std.totp.verify` (RFC 6238 one-time codes with SHA-1, SHA-256, or SHA-512 and a base32 secret from a credential), and `std.dataset.compare` (sorts two lists into only-in-A, only-in-B, same, and different by a key, naming the fields that differ).
