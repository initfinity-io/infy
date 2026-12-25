# @initfinity/catalog

The Initfinity node catalog: names, descriptions, fields and ports of node types, with the schema to validate it. Metadata only; it contains no node code.

Requires Node.js 22.13 or later, and is tested on Node 22 and 24. It is not tested on Bun, Deno, or in browsers.

```sh
npm install @initfinity/catalog
```

```js
import { parseCatalog } from '@initfinity/catalog';
import data from '@initfinity/catalog/data/catalog.json' with { type: 'json' };

const result = parseCatalog(data);
if (result.ok) console.log(result.catalog.nodes.map((n) => n.typeKey));
```

`data/catalog.de.json` has the German text.

ESM only; needs Node.js 22.13 or later. The API is unstable until 1.0. API reference: <https://docs.initfinity.io/modules/_initfinity_catalog.html>. Source and issues: <https://github.com/initfinity-io/infy>.

## License

The code is Apache-2.0 (`LICENSE`, `NOTICE`). The files in `data/` are under the Initfinity Catalog Data License (`DATA-LICENSE`).

Initfinity is a trademark of Magos Holdings, LLC.
