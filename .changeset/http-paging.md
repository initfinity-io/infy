---
'@initfinity/nodes-std': minor
---

`std.http` can read a list that comes in pages. Set `paging` to `link` (the `Link` header), `next` (an address or cursor in the reply), or `page` (a page number), and `items` gives the rows of all pages in one list. It gives all of them or fails: a page that fails, more than `maxPages` pages, or more than 10,000 rows is an error, and the next page must have the same origin as the first. A flow that does not set `paging` works as before.
