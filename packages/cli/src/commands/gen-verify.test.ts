// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { parseFlowFdl } from '@initfinity/fdl';
import { describe, expect, it } from 'vitest';
import { extractExample, matches, verifyFlow } from '../gen-verify.js';
import { testContext } from '../testing.js';
import { createRegistry } from './index.js';

const reg = createRegistry();
const flowOf = (op: string) => `#fdl 1
flow "Product"
input a=\`{"type":"number","required":true}\`
input b=\`{"type":"number","required":true}\`
output product=\`{"type":"number"}\`
m(std.math) op=${op}

$input.a -> m.a
$input.b -> m.b
m.out -> $output.product
`;
const example = (product: number) => `<example>{"input":{"a":6,"b":7},"expect":{"product":${product}}}</example>`;
const reply = (op: string, ex = example(42)) => `<fdl>\n${flowOf(op)}</fdl>\n${ex}`;
const MINE = ['--input', '{"a":6,"b":7}', '--expect', '{"product":42}'];

async function gen(args: string[], replies: string[], more: Record<string, unknown> = {}) {
  const sent: string[] = [];
  const asked: string[] = [];
  const ctx = Object.assign(testContext((more.files as Record<string, string>) ?? {}), {
    env: { OPENAI_API_KEY: 'k' },
    confirm: async (q: string) => {
      asked.push(q);
      return true;
    },
    llmFetch: async (_url: string, init: { body: string }) => {
      const content = replies[sent.length];
      sent.push(JSON.parse(init.body).messages.at(-1).content);
      return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
    },
    ...more,
  });
  const r = await reg.run(['gen', 'm.fdl', '--prompt', 'multiply a and b', ...args], ctx as never);
  const e = r.envelope as { data?: any; error?: any };
  const text = (await ctx.fs.exists('/work/m.fdl')) ? await ctx.fs.readText('/work/m.fdl') : undefined;
  return { exit: r.exit, data: e.data, error: e.error, sent, asked, text };
}

describe('gen --verify', () => {
  it("tries the flow on the model's example, and says whose it was", async () => {
    const r = await gen(['--verify'], [reply('mul')]);
    expect([r.exit, r.data.status, r.sent.length]).toEqual([0, 'written', 1]);
    expect(r.data.verification).toMatchObject({
      result: 'matched',
      example: { from: 'model' },
      outputs: { product: 42 },
    });
    expect(r.sent[0]).toContain('<example>');
    expect(r.text).not.toContain('example');
  });

  it('does not ask for an example, or run anything, without --verify', async () => {
    const r = await gen([], [reply('mul')]);
    expect(r.data.verification).toBeUndefined();
    expect(r.sent[0]).toBe('multiply a and b');
  });

  it("sends a wrong result back once, with the values, and holds the user's own back until then", async () => {
    const r = await gen(MINE, [reply('add', ''), reply('mul', '')]);
    expect(r.data).toMatchObject({
      status: 'written',
      repairs: 1,
      verification: { result: 'matched', example: { from: 'user' } },
    });
    expect(r.sent[0]).toContain('`product` (number)');
    expect(r.sent[0]).not.toContain('42');
    expect(r.sent[1]).toContain('product: expected 42, got 13');
    expect(r.sent[1]).toContain('m.out = 13');
    expect(r.sent[1]).toContain('$input.a = 6');
  });

  it('writes nothing and exits 3 when the result stays wrong; --keep-invalid keeps it', async () => {
    const r = await gen([...MINE, '--keep-invalid'], [reply('add'), reply('sub')]);
    expect([r.exit, r.data.status, r.sent.length, r.text]).toEqual([3, 'mismatched', 2, undefined]);
    expect(r.data.kept).toBe('m.invalid.fdl');
    expect(r.data.verification.outputs).toEqual({ product: -1 });
  });

  it('does not count a match when the model changed its example to fit', async () => {
    const r = await gen(['--verify'], [reply('add'), reply('add', example(13))]);
    expect(r.data).toMatchObject({
      status: 'written',
      verification: { result: 'not-verified', reason: 'example-changed' },
    });
  });

  it('still allows two repairs for errors after a wrong result', async () => {
    const r = await gen(MINE, [reply('add'), reply('mul').replace('std.math', 'std.nope'), reply('mul')]);
    expect(r.data).toMatchObject({ status: 'written', repairs: 2, verification: { result: 'matched' } });
  });

  it('refuses a bad example before asking the model', async () => {
    const bad = [
      ['--input', '{}'],
      ['--expect', '[1]'],
      ['--expect', '{}'],
      ['--expect', '{oops'],
    ];
    const all = await Promise.all(bad.map((a) => gen(a, [])));
    expect(all.map((r) => r.error.code)).toEqual(bad.map(() => 'USAGE_INVALID_VALUE'));
    expect(all.flatMap((r) => r.sent)).toEqual([]);
  });

  it('shows the result when it asks to approve an edit, and does not ask about a wrong one', async () => {
    const more = { files: { '/work/m.fdl': flowOf('add') }, interactive: true };
    const good = await gen(['--edit', ...MINE], [reply('mul')], more);
    expect(good.asked[0]).toMatch(/"add" -> "mul"[\s\S]*Verified: it gave the result you expected/);
    const wrong = await gen(['--edit', ...MINE], [reply('sub'), reply('sub')], more);
    expect([wrong.data.status, wrong.asked.length, wrong.text]).toEqual(['mismatched', 0, flowOf('add')]);
  });
});

describe('verifyFlow', () => {
  const run = (fdl: string, expected: Record<string, unknown> = {}, limit?: number, env = {}) =>
    verifyFlow(
      Object.assign(testContext({}), { env }) as never,
      parseFlowFdl(`#fdl 1\nflow "F"\noutput r=\`{}\`\n${fdl}\n`).flow,
      { from: 'model', input: {}, expect: expected },
      limit,
    );

  it('grants nothing: the network, files, and stored credentials stay out of reach', async () => {
    const net = await run(
      'h(std.http) url="https://x.test/" method=GET $needs=`{"net":["x.test"]}`\n\nh.body -> $output.r',
    );
    expect(net).toMatchObject({ result: 'not-verified', reason: 'permission' });
    const llm = await run(
      'p(std.const) value=hi\nl(std.llm)\n\np.out -> l.prompt\nl.text -> $output.r',
      {},
      undefined,
      {
        INFY_CRED_X: 'secret-value',
        INFY_LLM_MODEL: 'm',
        INFY_LLM_BASE_URL: 'https://x.test',
      },
    );
    expect(llm).toMatchObject({ result: 'not-verified', reason: 'permission' });
  });

  it('hands a whole list to code through a json input, as the prompt says', async () => {
    const sum = (kind: string) =>
      run(
        `l(std.const) value=\`[1,2,3]\`\ns(std.code) inputs=\`["x:${kind}"]\` outputs=\`["y:number"]\` source="return { y: inputs.x.length };"\n\nl.out -> s.x\ns.y -> $output.r`,
        { r: 3 },
      );
    expect((await sum('json')).result).toBe('matched');
    expect((await sum('array')).outputs).toEqual({ r: 1 });
  });

  it('stops a flow that runs too long, and says so', async () => {
    const r = await run(
      'c(std.const) value=1\nd(std.delay) ms=60000\n\nc.out -> d.in\nd.out -> $output.r',
      { r: 1 },
      200,
    );
    expect(r).toMatchObject({ result: 'not-verified', reason: 'time-limit' });
  });

  it('counts a failed run as wrong, and one with nothing expected as not verified', async () => {
    const code = (source: string) =>
      run(
        `c(std.const) value=1\ns(std.code) inputs=\`["x:number"]\` outputs=\`["y:number"]\` source=\`${source}\`\n\nc.out -> s.x\ns.y -> $output.r`,
      );
    expect(await code('throw new Error("boom");')).toMatchObject({
      result: 'mismatched',
      details: [expect.stringContaining('boom')],
    });
    expect(await code('return { y: 2 };')).toMatchObject({ result: 'not-verified', reason: 'nothing-to-compare' });
  });
});

describe('examples', () => {
  it('compares as JSON, with room for floating point', () => {
    expect(matches(0.3, 0.1 + 0.2)).toBe(true);
    expect(matches({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true);
    for (const [w, g] of [
      [1, '1'],
      [1, 1.001],
      [[1], [1, 2]],
      [{ a: 1 }, { a: 1, b: 2 }],
      [null, undefined],
    ])
      expect(matches(w, g)).toBe(false);
  });
  it('reads the block models write, and nothing else', () => {
    const ok = { from: 'model', input: { a: 1 }, expect: { b: 2 } };
    expect(extractExample('<example>\n```json\n{"input":{"a":1},"expect":{"b":2}}\n```\n</example>')).toEqual(ok);
    for (const bad of [
      'none',
      '<example>{oops}</example>',
      '<example>[1]</example>',
      '<example>{"expect":3}</example>',
    ])
      expect(extractExample(bad)).toBeUndefined();
  });
});
