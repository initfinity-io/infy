# @initfinity/runtime

The Initfinity flow runtime: compiles an `initfinity.flow/1` flow into a plan, runs it with a pure scheduler and a driver that performs the side effects, and records traces.

Requires Node.js 22.13 or later, and is tested on Node 22 and 24. It is not tested on Bun, Deno, or in browsers.

```sh
npm install @initfinity/runtime @initfinity/nodes-std @initfinity/host-node
```

```js
import { compile } from '@initfinity/runtime';
import { stdImpls, stdRegistry } from '@initfinity/nodes-std';
import { createNodeHost } from '@initfinity/host-node';

const flow = {
  format: 'initfinity.flow/1',
  id: 'hello',
  name: 'Hello',
  nodes: [{ id: 'a', type: 'std.const', version: 1, config: { value: 'hello' } }],
  edges: [],
};

const host = createNodeHost({ nodes: stdImpls(), permissions: { net: false, fs: false, env: false, exec: false, code: true, secrets: false, caps: [] } });
const { plan, diagnostics } = compile(flow, stdRegistry(), host.info);
host.dispose();

console.log(plan ? 'compiled' : 'failed', diagnostics);
```

`compile(flow, registry, host)` returns a `plan` and `diagnostics`. Running a plan needs a host; on Node use `@initfinity/host-node`, whose README shows how to run it. To only run flows, install the command line instead: `npm install -g initfinity`.

ESM only; needs Node.js 22.13 or later. The API is unstable until 1.0. API reference: <https://docs.initfinity.io/modules/_initfinity_runtime.html>. Source and issues: <https://github.com/initfinity-io/infy>.

## License

FSL-1.1-ALv2 (Functional Source License), which is source-available rather than open source. Each version becomes Apache-2.0 two years after it is released. See `LICENSE` and `NOTICE`.

Initfinity is a trademark of Magos Holdings, LLC.
