// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { describe, expect, it } from 'vitest';
import { MAX_RUNNING } from '../mcp-flows.js';
import { testContext } from '../testing.js';
import { createRegistry } from './index.js';

const reg = createRegistry();
const ADD = `#fdl 1
flow "Add numbers" version="1.0.0" description="Adds two numbers." tool=true
input a=\`{"type":"number","required":true}\`
input b=\`{"type":"number","default":10}\`
output sum=\`{"type":"number"}\`
s(std.math) op=add

$input.a -> s.a
$input.b -> s.b
s.out -> $output.sum
`;
const ASK = `#fdl 1
flow "Ask twice" description="Asks two people." tool=true
output done=\`{}\`
one(std.approve) title="First?"
two(std.approve) title="Second?"

one.approved -> two.in
two.approved -> $output.done
`;
const GET = `#fdl 1
flow "Fetch it" description="Fetches a page." tool=true
output body=\`{}\`
h(std.http) url="https://api.example.test/x"

h.body -> $output.body
`;
const PLAIN = '#fdl 1\nflow "Plain"\na(std.const) value=1\n';
const files = {
  '/work/flows/add.fdl': ADD,
  '/work/flows/ask.fdl': ASK,
  '/work/flows/get.fdl': GET,
  '/work/flows/plain.fdl': PLAIN,
};
const cli = async (argv: string[], over: Record<string, string> = files) => {
  const r = await reg.run(argv, testContext(over));
  const e = r.envelope as { data?: any; error?: any };
  return { exit: r.exit, data: e.data, error: e.error };
};

describe('tools', () => {
  it('lists flows that ask to be tools with what they need, and says why others cannot be', async () => {
    const { data } = await cli(['tools', 'list'], {
      ...files,
      '/work/flows/zz-same.fdl': ADD,
      '/work/flows/zz-untyped.fdl': '#fdl 1\nflow "Untyped" tool=true\na(std.const) value=1\n',
      '/work/flows/zz-resume.fdl': ADD.replace('Add numbers', 'Resume'),
      '/work/flows/zz-broken.fdl': ADD.replace('Add numbers', 'Broken').replace('std.math', 'std.nope'),
    });
    expect(data.tools).toEqual([
      {
        name: 'add_numbers',
        title: 'Add numbers',
        description: 'Adds two numbers.',
        file: 'flows/add.fdl',
        needs: [],
        hosts: [],
      },
      expect.objectContaining({ name: 'ask_twice' }),
      expect.objectContaining({ name: 'fetch_it', needs: ['net'] }),
    ]);
    expect(data.skipped.map((s: any) => `${s.file} ${s.reason}`)).toEqual([
      expect.stringMatching(/zz-broken.*IF1001/),
      expect.stringMatching(/zz-resume.*taken/),
      expect.stringMatching(/zz-same.*already used by flows\/add\.fdl/),
      expect.stringMatching(/zz-untyped.*IF1407/),
    ]);
  });
  it('explains a named file that is not a tool', async () => {
    expect((await cli(['tools', 'list', 'flows/plain.fdl'])).data.skipped[0].reason).toContain('tool: true');
    const r = await cli(['tools', 'schema', 'x', '--in', 'flows/plain.fdl']);
    expect(r.exit).toBe(5);
    expect(r.error.message).toContain('flows/plain.fdl');
  });
  it('prints the definition', async () => {
    expect((await cli(['tools', 'schema', 'add_numbers'])).data).toMatchObject({
      name: 'add_numbers',
      inputSchema: { required: ['a'], properties: { b: { default: 10 } } },
      outputSchema: { properties: { sum: { type: 'number' } } },
    });
    expect((await cli(['tools', 'schema', 'nope'])).error.message).toContain('add_numbers, ask_twice, fetch_it');
  });
  it('calls one with strict input and named results', async () => {
    const ok = await cli(['tools', 'call', 'add_numbers', '--input', '{"a":1}']);
    expect(ok.data).toEqual({ runId: expect.any(String), status: 'succeeded', result: { sum: 11 }, diagnostics: [] });
    expect((await cli(['tools', 'call', 'add_numbers', '--input', '{"a":"1"}'])).exit).toBe(2);
    expect((await cli(['tools', 'call', 'add_numbers'])).error.message).toContain('IF2101');
    expect((await cli(['tools', 'call', 'fetch_it'])).exit).toBe(13);
  });
  it('prints every port and the trace when asked, and whenever the run did not succeed', async () => {
    const full = await cli(['tools', 'call', 'add_numbers', '--input', '{"a":1}', '--trace']);
    expect(full.data).toMatchObject({ result: { sum: 11 }, outputs: { 's.out': 11 }, trace: [{ nodeId: 's' }] });
    const waiting = await cli(['tools', 'call', 'ask_twice']);
    expect(waiting).toMatchObject({ exit: 11, data: { status: 'suspended', awaiting: [expect.any(String)] } });
    expect(waiting.data).toHaveProperty('trace');
  });
  it('gives an empty result for a flow that declares no outputs, and prints text without the trace', async () => {
    const quiet = ADD.replace(/^output.*\n/m, '').replace(/^s\.out.*\n/m, '');
    const { data } = await cli(['tools', 'call', 'add_numbers', '--input', '{"a":1}'], {
      '/work/flows/add.fdl': quiet,
    });
    expect(data).toMatchObject({ status: 'succeeded', result: {} });
    const { command } = reg.resolve(['tools', 'call', 'add_numbers']);
    const text = command.render?.(
      { runId: 'r', status: 'succeeded', result: { sum: 11 }, diagnostics: [] },
      testContext(),
    );
    expect(text).toBe('succeeded: r\nresult.sum = 11');
  });
});

/** A live client: sends messages, and waits for the answer to each. */
async function serve(argv: string[], body: (c: Client) => Promise<void>, over: Record<string, string> = files) {
  const queue: string[] = [];
  let wake = () => {};
  let open = true;
  const answers: any[] = [];
  const ctx = Object.assign(testContext(over), {
    stdio: {
      lines: (async function* () {
        while (open || queue.length) {
          if (queue.length) yield queue.shift() as string;
          else await new Promise<void>((r) => (wake = r));
        }
      })(),
      write: (l: string) => void answers.push(JSON.parse(l)),
    },
  });
  const done = reg.run(['mcp', 'serve', ...argv], ctx);
  let id = 0;
  const send = (m: object) => {
    queue.push(JSON.stringify({ jsonrpc: '2.0', ...m }));
    wake();
  };
  const wait = async (n: number) => {
    for (let i = 0; i < 400; i++) {
      const a = answers.find((x) => x.id === n);
      if (a) return a;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`no answer to ${n}`);
  };
  const ask = (method: string, params: object = {}) => {
    const n = ++id;
    send({ id: n, method, params });
    return wait(n);
  };
  const call = async (name: string, args: object = {}) => {
    const { result } = await ask('tools/call', { name, arguments: args });
    return { ...result, said: JSON.parse(result.content[0].text) };
  };
  try {
    await body({ send, wait, ask, call, answers, logs: ctx.logs });
  } finally {
    open = false;
    wake();
  }
  return done;
}
interface Client {
  send(m: object): void;
  wait(n: number): Promise<any>;
  ask(method: string, params?: object): Promise<any>;
  call(name: string, args?: object): Promise<any>;
  answers: any[];
  logs: string[];
}

describe('mcp serve', () => {
  it('offers only the flows whose permissions were given, and says what it left out', async () => {
    await serve([], async ({ ask, logs }) => {
      const init = await ask('initialize', { protocolVersion: '2025-11-25' });
      expect(init.result).toMatchObject({ protocolVersion: '2025-11-25', serverInfo: { name: 'initfinity-flows' } });
      const { tools } = (await ask('tools/list')).result;
      expect(tools.map((t: any) => t.name)).toEqual(['add_numbers', 'ask_twice', 'resume']);
      expect(tools[0].annotations.readOnlyHint).toBe(true);
      expect(logs.join('\n')).toMatch(/left out flows\/get\.fdl.*--allow-net/);
      expect((await ask('tools/call', { name: 'fetch_it' })).error.code).toBe(-32602);
      expect((await ask('nope')).error.code).toBe(-32601);
    });
    await serve(['--allow-net', 'api.example.test'], async ({ ask, logs }) => {
      const t = (await ask('tools/list')).result.tools.find((x: any) => x.name === 'fetch_it');
      expect(t.annotations.readOnlyHint).toBeUndefined();
      expect(logs.join('\n')).toContain('may use net');
    });
  });
  it('returns the declared outputs, and refuses input that does not fit without repeating it', async () => {
    await serve(['flows/add.fdl'], async ({ call }) => {
      const ok = await call('add_numbers', { a: 1, b: 2 });
      expect(ok).toMatchObject({ isError: false, structuredContent: { sum: 3 }, said: { sum: 3 } });
      const bad = await call('add_numbers', { a: 's3cret' });
      expect(bad).toMatchObject({ isError: true, said: { status: 'invalid-input', error: { code: 'IF2102' } } });
      expect(JSON.stringify(bad)).not.toContain('s3cret');
      expect(bad.structuredContent).toBeUndefined();
    });
  });
  it('returns the prompt of a waiting run, and resume continues only that run', async () => {
    await serve(['flows/ask.fdl'], async ({ call }) => {
      const first = await call('ask_twice');
      expect(first).toMatchObject({ isError: true, said: { status: 'suspended' } });
      expect(JSON.stringify(first.said.waiting)).toContain('First?');
      const { runId } = first.said;
      expect((await call('resume', { runId: 'other', answer: 'approve' })).said.status).toBe('unknown-run');
      const invalid = await call('resume', { runId, answer: 'maybe' });
      expect(invalid.said.status).toBe('suspended');
      const second = await call('resume', { runId, answer: 'approve' });
      expect(JSON.stringify(second.said.waiting)).toContain('Second?');
      expect(await call('resume', { runId, answer: 'approve' })).toMatchObject({ isError: false });
      expect((await call('resume', { runId, answer: 'approve' })).said.status).toBe('unknown-run');
    });
  });
  const SLOW = `#fdl 1
flow "Slow" description="Waits." tool=true
output o=\`{}\`
w(std.delay) ms=600

w.out -> $output.o
`;
  it('answers other messages during a run, stops a canceled one without an answer, and limits how many run', async () => {
    await serve(
      ['flows/slow.fdl'],
      async ({ send, wait, ask, answers }) => {
        send({ id: 500, method: 'tools/call', params: { name: 'slow' } });
        expect((await ask('ping')).result).toEqual({});
        expect(answers.some((a) => a.id === 500)).toBe(false);
        send({ method: 'notifications/cancelled', params: { requestId: 500 } });
        for (let i = 0; i < MAX_RUNNING + 1; i++) send({ id: 600 + i, method: 'tools/call', params: { name: 'slow' } });
        const texts = await Promise.all(Array.from({ length: MAX_RUNNING }, (_, i) => wait(601 + i)));
        expect(texts.filter((t) => t.result.isError).length).toBeGreaterThanOrEqual(1);
        expect((await wait(600)).result.isError).toBe(false);
        expect(answers.some((a) => a.id === 500)).toBe(false);
      },
      { '/work/flows/slow.fdl': SLOW },
    );
  });
  it('does not start with nothing to serve', async () => {
    const r = await serve([], async () => {}, { '/work/flows/plain.fdl': PLAIN });
    expect(r.exit).toBe(5);
  });
});

describe('plan', () => {
  it('plans a flow with a table node, and reports the permission it needs', async () => {
    const t = '#fdl 1\nflow "T"\nt(std.table.find) file="/x/a.sqlite" table=p\n';
    const { data } = await cli(['plan', 'flows/t.fdl'], { '/work/flows/t.fdl': t });
    expect(data.diagnostics).toEqual([]);
    expect(data.declaration.needs).toContain('cap:table');
  });
});
