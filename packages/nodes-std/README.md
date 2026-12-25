# @initfinity/nodes-std

The standard `std.*` nodes for the Initfinity flow runtime: data and text handling, logic, math, HTTP, time, cryptography, model calls, tables in SQLite files, and more. None of them needs a user interface.

Requires Node.js 22.13 or later, and is tested on Node 22 and 24. It is not tested on Bun, Deno, or in browsers.

```sh
npm install @initfinity/nodes-std
```

```js
import { stdNodes, stdRegistry } from '@initfinity/nodes-std';

console.log(stdNodes.length, 'nodes, for example', stdRegistry().keys().slice(0, 3));
```

`stdRegistry()` gives the compiler the node types and `stdImpls()` gives a host their implementations; `@initfinity/host-node` has a complete example. To browse the nodes, run `infy nodes list` with the command line installed.

ESM only; needs Node.js 22.13 or later. The API is unstable until 1.0. API reference: <https://docs.initfinity.io/modules/_initfinity_nodes-std.html>. Source and issues: <https://github.com/initfinity-io/infy>.

## License

FSL-1.1-ALv2 (Functional Source License), which is source-available rather than open source. Each version becomes Apache-2.0 two years after it is released. See `LICENSE` and `NOTICE`.

Initfinity is a trademark of Magos Holdings, LLC.
