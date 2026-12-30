// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { stdRegistry } from '@initfinity/nodes-std';
import { describe, expect, it } from 'vitest';
import { checkV1 } from '../check-v1.js';
import { extractFdl } from '../gen-flow.js';
import { GEN_EXAMPLES, genSystemPrompt, nodeList } from '../gen-prompt.js';
import { HOST_NOT_DECLARED } from '../host-needs.js';
import { mcpTools } from '../mcp.js';
import { testContext } from '../testing.js';
import { createRegistry } from './index.js';

const reg = createRegistry();
const GOOD = `#fdl 1
flow "Multiply"
# the two numbers
a(std.const) value=6
b(std.const) value=7
m(std.math) op="mul"

a.out -> m.a
b.out -> m.b
`;
const BAD = GOOD.replace('std.math', 'std.multiply');
const tag = (fdl: string) => `It multiplies.\n<fdl>\n${fdl}</fdl>`;

interface Reply {
  text?: string;
  finish?: string;
  status?: number;
  body?: string;
  /** Prompt tokens the server says it read. */
  read?: number;
}
async function gen(argv: string[], replies: Array<string | Reply>, more: Record<string, unknown> = {}) {
  const sent: Array<{ messages: Array<{ role: string; content: string }>; model: string }> = [];
  const files = (more.files as Record<string, string>) ?? {};
  const ctx = Object.assign(testContext(files), {
    env: { OPENAI_API_KEY: 'sk-secret' },
    llmFetch: async (_url: string, init: { body: string }) => {
      const raw = replies[sent.length];
      sent.push(JSON.parse(init.body));
      if (raw === undefined) throw new Error('unexpected model call');
      const r: Reply = typeof raw === 'string' ? { text: raw } : raw;
      if (r.status) return new Response(r.body ?? 'nope', { status: r.status });
      return new Response(
        JSON.stringify({
          model: 'answering-model',
          choices: [{ message: { content: r.text }, finish_reason: r.finish ?? 'stop' }],
          usage: { prompt_tokens: r.read ?? 5000, completion_tokens: 10 },
        }),
      );
    },
    ...more,
  });
  const r = await reg.run(['gen', ...argv], ctx as never);
  const read = async (f: string) => ((await ctx.fs.exists(`/work/${f}`)) ? ctx.fs.readText(`/work/${f}`) : undefined);
  const e = r.envelope as { data?: any; error?: any };
  return { ...r, data: e.data, error: e.error, sent, ctx, read };
}
const ARGS = ['m.fdl', '--prompt', 'multiply 6 and 7'];

describe('gen', () => {
  it('writes a valid flow, formatted and with its comments, and reports it', async () => {
    const r = await gen(ARGS, [tag(GOOD)]);
    expect(r.exit).toBe(0);
    const text = await r.read('m.fdl');
    expect(text).toContain('m(std.math) op=mul');
    expect(text).toContain('# the two numbers');
    expect(r.data).toMatchObject({
      status: 'written',
      repairs: 0,
      ai: { via: 'OPENAI_API_KEY', model: 'answering-model' },
      usage: { inputTokens: 5000, outputTokens: 10 },
      nodes: [{ id: 'a' }, { id: 'b' }, { id: 'm', type: 'std.math' }],
      hosts: [],
    });
    expect(r.ctx.logs[0]).toMatch(/^Using .* via OPENAI_API_KEY$/);
    expect(JSON.stringify([r.envelope, r.ctx.logs])).not.toContain('sk-secret');
  });

  it('declares the hosts a flow calls, so it can run once they are allowed', async () => {
    const r = await gen(ARGS, [tag(GEN_EXAMPLES[1]!.fdl + '\n')]);
    expect(r.data.hosts).toEqual(['jsonplaceholder.typicode.com']);
    expect(r.data.needs).toContain('net');
    expect(await r.read('m.fdl')).toContain('$needs=`{"net":["jsonplaceholder.typicode.com"]}`');
  });

  it('warns when an address arrives on an edge, so no host can be declared', async () => {
    const wired = `#fdl 1\nflow "Feed"\nu(std.const) value="https://x.test/a"\nl(std.link-preview)\n\nu.out -> l.url\n`;
    const r = await gen(ARGS, [tag(wired)]);
    expect(r.data).toMatchObject({ status: 'written', diagnostics: [{ code: 'host-not-declared', nodeId: 'l' }] });
  });

  it('sends the errors back, keeping only the latest attempt', async () => {
    const r = await gen(ARGS, [tag(BAD), tag(BAD.replace('Multiply', 'Second')), tag(GOOD)]);
    expect(r.data).toMatchObject({ status: 'written', repairs: 2, usage: { inputTokens: 15000, outputTokens: 30 } });
    expect(r.sent.map((s) => s.messages.length)).toEqual([2, 4, 4]);
    expect(r.sent[1]!.messages[3]!.content).toMatch(/node m.*std\.multiply.*IF1001/);
    expect(r.sent[2]!.messages[2]!.content).toContain('Second');
  });

  it('after two repairs gives up, exits 3, and writes nothing', async () => {
    const r = await gen(ARGS, [tag(BAD), tag(BAD), tag(BAD)]);
    expect(r.exit).toBe(3);
    expect(r.sent).toHaveLength(3);
    expect(r.data.status).toBe('invalid');
    expect(r.data.diagnostics.map((d: any) => d.code)).toContain('IF1001');
    expect(await r.read('m.fdl')).toBeUndefined();
  });

  it('--keep-invalid keeps it under another name, never the one asked for', async () => {
    const r = await gen([...ARGS, '--keep-invalid'], [tag(BAD), tag(BAD), tag(BAD)]);
    expect(r.data.kept).toBe('m.invalid.fdl');
    expect(await r.read('m.invalid.fdl')).toContain('std.multiply');
    expect(await r.read('m.fdl')).toBeUndefined();
  });

  it('--keep-invalid does not overwrite an earlier kept file, unless --force', async () => {
    const files = { '/work/m.invalid.fdl': 'earlier' };
    const r = await gen([...ARGS, '--keep-invalid'], [tag(BAD), tag(BAD), tag(BAD)], { files });
    expect(r.data.kept).toBe('m.invalid-2.fdl');
    expect(await r.read('m.invalid.fdl')).toBe('earlier');
    expect(await r.read('m.invalid-2.fdl')).toContain('std.multiply');
    const forced = await gen([...ARGS, '--keep-invalid', '--force'], [tag(BAD), tag(BAD), tag(BAD)], { files });
    expect(forced.data.kept).toBe('m.invalid.fdl');
    expect(await forced.read('m.invalid.fdl')).toContain('std.multiply');
  });

  it('does not ask the model when the file exists, the name is wrong, or the request is empty', async () => {
    const files = { '/work/m.fdl': GOOD };
    const clash = await gen(ARGS, [], { files });
    expect([clash.exit, clash.error.code]).toEqual([6, 'CONFLICT']);
    expect((await gen(['m.json', '--prompt', 'x'], [])).error.code).toBe('USAGE_INVALID_VALUE');
    expect((await gen(['m.fdl', '--prompt', '  '], [])).error.message).toMatch(/empty/);
    const forced = await gen([...ARGS, '--force'], [tag(GOOD.replace('6', '60'))], { files });
    expect(forced.exit).toBe(0);
    expect(await forced.read('m.fdl')).toContain('value=60');
  });

  it('does not overwrite a file that appeared while the model was answering', async () => {
    const r = await gen(ARGS, [], {
      llmFetch: async () => {
        await late.fs.writeFile('/work/m.fdl', 'mine');
        return new Response(JSON.stringify({ choices: [{ message: { content: tag(GOOD) } }] }));
      },
      ...(() => ({ fs: late.fs }))(),
    });
    expect(r.error.code).toBe('CONFLICT');
    expect(await late.fs.readText('/work/m.fdl')).toBe('mine');
  });
  const late = testContext({});

  it('reads the request from stdin with --prompt -', async () => {
    const lines = (async function* () {
      yield 'multiply';
      yield 'two numbers';
    })();
    const r = await gen(['m.fdl', '--prompt', '-'], [tag(GOOD)], { stdio: { lines, write: () => {} } });
    expect(r.sent[0]!.messages[1]!.content).toBe('multiply\ntwo numbers');
  });

  it('refuses a reply that was cut off, even one that parses', async () => {
    const r = await gen(ARGS, [{ text: `<fdl>\n${GOOD}`, finish: 'length' }]);
    expect(r.error).toMatchObject({ code: 'AI_REPLY', message: expect.stringMatching(/cut off/) });
    expect(await r.read('m.fdl')).toBeUndefined();
  });

  it('refuses a reply without a flow, and treats one without nodes as an error to repair', async () => {
    expect((await gen(ARGS, ['Sorry, I cannot.'])).error.code).toBe('AI_REPLY');
    const r = await gen(ARGS, [tag('#fdl 1\nflow "Empty"\n'), tag(GOOD)]);
    expect(r.data).toMatchObject({ status: 'written', repairs: 1 });
  });

  it.each([
    [401, 'AUTH_REQUIRED', 4],
    [402, 'RATE_LIMITED', 7],
    [404, 'USAGE_INVALID_VALUE', 2],
    [429, 'RATE_LIMITED', 7],
    [500, 'NETWORK', 8],
  ])('a %i from the AI is %s, and no other AI is tried', async (status, code, exit) => {
    const r = await gen(ARGS, [{ status }]);
    expect([r.error.code, r.exit, r.sent.length]).toEqual([code, exit, 1]);
    expect(r.error.message).toContain('OPENAI_API_KEY');
  });

  it('warns once when the server read only part of the request', async () => {
    const cut = await gen(ARGS, [
      { text: tag(BAD), read: 2050 },
      { text: tag(GOOD), read: 2050 },
    ]);
    expect(cut.ctx.logs.filter((l: string) => /read only 2050 tokens/.test(l))).toHaveLength(1);
    expect((await gen(ARGS, [tag(GOOD)])).ctx.logs.join()).not.toMatch(/read only/);
  });

  it('stops when interrupted', async () => {
    const abort = new AbortController();
    const r = await gen(ARGS, [], {
      signal: abort.signal,
      llmFetch: async (_u: string, init: { signal: AbortSignal }) => {
        abort.abort();
        init.signal.throwIfAborted();
      },
    });
    expect(r.error.message).toMatch(/Canceled/);
  });

  it('strips control characters from model text on a terminal', () => {
    const cmd = reg.list().find((c) => c.path[0] === 'gen')!;
    const out = cmd.render!(
      {
        path: 'm.fdl',
        status: 'invalid',
        ai: { via: 'x' },
        repairs: 2,
        nodes: [],
        needs: [],
        hosts: [],
        credentials: [],
        diagnostics: [{ severity: 'error', code: 'c', message: 'bad \u001b]52;c;eA==\u0007', line: 1, column: 1 }],
      },
      testContext({}),
    );
    expect(out).not.toMatch(/[\u001b\u0007]/);
  });

  it('is not offered to agents over MCP', () => {
    expect(mcpTools(reg, 'all').map((t) => t.tool.name)).not.toContain('gen');
  });
});

describe('gen prompt', () => {
  it.each(GEN_EXAMPLES.map((e) => [e.request, e.fdl]))('example "%s" passes a strict check', async (_, fdl) => {
    // `gen` declares the host itself after the model answers, so its examples leave it out.
    const { diagnostics } = await checkV1(`${fdl}\n`, '.fdl', true);
    expect(diagnostics.filter((d) => d.code !== HOST_NOT_DECLARED)).toEqual([]);
  });

  it.each([
    [0, { n: 15 }, { message: 'above' }],
    [0, { n: 3 }, { message: 'not above' }],
    [2, {}, { result: 42 }],
  ])('example %i given %j gives %j', async (i, input, result) => {
    const ctx = testContext({ '/work/e.fdl': `${GEN_EXAMPLES[i]!.fdl}\n` });
    const r = await reg.run(['run', 'e.fdl', '--input', JSON.stringify(input)], ctx);
    expect((r.envelope as { data?: any }).data.result).toEqual(result);
  });

  it('lists standard nodes with ports and fields, and fits a free account with room for repairs', () => {
    const list = nodeList(stdRegistry());
    expect(list).toMatch(/^std\.math \| in a:number, b\?:number \| out out:number \| op:add\|sub/m);
    expect(list).not.toContain('std.subflow');
    // The service takes 48,000 characters for generation on a free plan.
    expect(genSystemPrompt(stdRegistry()).length).toBeLessThan(30_000);
  });
});

describe('extractFdl', () => {
  it('finds the flow in the shapes models use', () => {
    const body = '#fdl 1\nflow "X"';
    for (const reply of [
      `Text <fdl>\n${body}\n</fdl> more`,
      `I put it in <fdl> tags.\n<fdl>\n${body}\n</fdl>`,
      `<fdl>\n\`\`\`fdl\n${body}\n\`\`\`\n</fdl>`,
      `Here:\n\`\`\`\n${body}\n\`\`\``,
      body,
    ])
      expect(extractFdl(reply), reply).toBe(`${body}\n`);
    expect(extractFdl('No flow here')).toBeUndefined();
    expect(extractFdl('<fdl></fdl>')).toBeUndefined();
  });
});
