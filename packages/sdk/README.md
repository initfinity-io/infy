# @initfinity/sdk

A typed `flow()` builder that emits `initfinity.flow/1` JSON. Node ids are your own strings, so two runs give the same flow. The hosted API client is `@initfinity/client`.

Requires Node.js 22.13 or later, and is tested on Node 22 and 24. It is not tested on Bun, Deno, or in browsers.

```sh
npm install @initfinity/sdk
```

```js
import { flow } from '@initfinity/sdk';

const f = flow('sum', { name: 'Sum' });
const a = f.node('a', 'std.const', { value: 2 });
const b = f.node('b', 'std.const', { value: 3 });
const s = f.node('s', 'std.math', { op: 'add' });
f.connect(a.port('out'), s.port('a'));
f.connect(b.port('out'), s.port('b'));

console.log(JSON.stringify(f.build(), null, 2));
```

ESM only; needs Node.js 22.13 or later. The API is unstable until 1.0. API reference: <https://docs.initfinity.io/modules/_initfinity_sdk.html>. Source and issues: <https://github.com/initfinity-io/infy>.

## License

Apache-2.0; see `LICENSE` and `NOTICE`.

Initfinity is a trademark of Magos Holdings, LLC.
