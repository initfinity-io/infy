# @initfinity/flow-schema

TypeScript types, JSON Schema and structural validation for the `initfinity.flow/1` format. No runtime dependency.

Requires Node.js 22.13 or later, and is tested on Node 22 and 24. It is not tested on Bun, Deno, or in browsers.

```sh
npm install @initfinity/flow-schema
```

```js
import { validateFlow } from '@initfinity/flow-schema';

const { flow, diagnostics } = validateFlow({
  format: 'initfinity.flow/1',
  id: 'hello',
  name: 'Hello',
  nodes: [{ id: 'a', type: 'std.const', version: 1, config: { value: 'hello' } }],
  edges: [],
});
```

The JSON Schema is exported as `@initfinity/flow-schema/flow.schema.json` for editors and other languages.

ESM only; needs Node.js 22.13 or later. The API is unstable until 1.0. API reference: <https://docs.initfinity.io/modules/_initfinity_flow-schema.html>. Source and issues: <https://github.com/initfinity-io/infy>.

## License

Apache-2.0; see `LICENSE` and `NOTICE`.

Initfinity is a trademark of Magos Holdings, LLC.
