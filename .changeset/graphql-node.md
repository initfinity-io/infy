---
'@initfinity/nodes-std': minor
---

New node: `std.graphql` sends a query with variables to a GraphQL endpoint and gives back `data` and `errors`. A server reports a failed query with status 200 and an `errors` list, so the node fails on that list by default and carries it on the error edge; set `onErrors` to `output` to keep partial data.
