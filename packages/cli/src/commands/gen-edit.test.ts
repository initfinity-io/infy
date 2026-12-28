// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { parseFlowFdl } from '@initfinity/fdl';
import { stdRegistry } from '@initfinity/nodes-std';
import { describe, expect, it } from 'vitest';
import { likelySecrets } from '../gen-edit.js';
import { testContext } from '../testing.js';
import { createRegistry } from './index.js';

const reg = createRegistry();
const FLOW = `#fdl 1
flow "Multiply" id=flow-abc123

# the two numbers
a(std.const) value=6
b(std.const) value=7
m(std.math) op=mul

a.out -> m.a
b.out -> m.b

layout \`{"nodes":{"a":{"x":10,"y":20},"b":{"x":30,"y":40}},"hostedFlowId":"hosted-1"}\`
`;
/** What a model sends back: no id, no layout. */
const reply = (fdl: string) => `<fdl>\n${fdl.replace(' id=flow-abc123', '').replace(/layout .*\n/, '')}</fdl>`;
const CHANGED = FLOW.replace('value=7', 'value=8');

async function edit(
  o: {
    file?: string;
    replies?: string[];
    args?: string[];
    answer?: boolean;
    interactive?: boolean;
    during?: string;
  } = {},
) {
  const sent: string[] = [];
  const asked: string[] = [];
  const base = testContext(o.file === '' ? {} : { '/work/m.fdl': o.file ?? FLOW });
  const ctx = Object.assign(base, {
    env: { OPENAI_API_KEY: 'k' },
    interactive: o.interactive ?? true,
    confirm: async (q: string) => {
      asked.push(q);
      return o.answer ?? true;
    },
    llmFetch: async (_url: string, init: { body: string }) => {
      const content = (o.replies ?? [reply(CHANGED)])[sent.length];
      sent.push(JSON.parse(init.body).messages.at(-1).content);
      if (o.during !== undefined) await base.fs.writeFile('/work/m.fdl', o.during);
      return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
    },
  });
  const r = await reg.run(['gen', 'm.fdl', '--edit', '--prompt', 'use 8', ...(o.args ?? [])], ctx as never);
  const e = r.envelope as { data?: any; error?: any };
  const text = (await ctx.fs.exists('/work/m.fdl')) ? await ctx.fs.readText('/work/m.fdl') : '';
  return { exit: r.exit, data: e.data, error: e.error, sent, asked, text };
}

describe('gen --edit', () => {
  it('shows the difference, asks, and saves, keeping the id, positions, host link, and comments', async () => {
    const r = await edit();
    expect(r.exit).toBe(0);
    expect(r.asked).toHaveLength(1);
    expect(r.asked[0]).toContain('config.value: 7 -> 8');
    expect(r.data).toMatchObject({ status: 'written', edit: { approved: true, newAccess: [], lostComments: [] } });
    const { flow } = parseFlowFdl(r.text);
    expect(flow.id).toBe('flow-abc123');
    expect(flow.layout).toEqual(parseFlowFdl(FLOW).flow.layout);
    expect(r.text).toContain('# the two numbers');
  });

  it('sends the flow and the request, without positions', async () => {
    const [sent] = (await edit()).sent;
    expect(sent).toContain('m(std.math) op=mul');
    expect(sent).toContain('Change it as follows: use 8');
    expect(sent).not.toMatch(/layout|hosted-1/);
  });

  it('leaves the file alone when the answer is no', async () => {
    const r = await edit({ answer: false });
    expect([r.exit, r.data.status, r.text]).toEqual([0, 'declined', FLOW]);
  });

  it('refuses before asking the model when nobody can approve, unless --yes', async () => {
    const no = await edit({ interactive: false });
    expect([no.error.code, no.sent.length]).toEqual(['CONFIRMATION_REQUIRED', 0]);
    const yes = await edit({ interactive: false, args: ['--yes'] });
    expect(yes.asked).toHaveLength(0);
    expect(yes.data).toMatchObject({ status: 'written', edit: { approved: false } });
    expect(yes.text).toContain('value=8');
  });

  it('refuses a missing file, one with errors, and --force, before asking the model', async () => {
    const missing = await edit({ file: '' });
    const broken = await edit({ file: FLOW.replace('std.math', 'std.nope') });
    const force = await edit({ args: ['--force'] });
    expect([missing, broken, force].map((r) => r.error.code)).toEqual([
      'NOT_FOUND',
      'USAGE_INVALID_VALUE',
      'USAGE_INVALID_VALUE',
    ]);
    expect([missing, broken, force].flatMap((r) => r.sent)).toEqual([]);
  });

  it('does not send a file that seems to hold a secret, and never prints the value', async () => {
    const file = FLOW.replace('value=6', 'value="sk-abcdefghijklmnop1234"');
    const r = await edit({ file });
    expect(r.sent).toEqual([]);
    expect(r.error.message).toContain('a.value');
    expect(JSON.stringify(r.error)).not.toContain('abcdefghijklmnop');
    expect((await edit({ file, args: ['--allow-secrets'], replies: [reply(file)] })).sent).toHaveLength(1);
  });

  it('saves nothing when the file changed meanwhile, or the model changed nothing', async () => {
    const other = FLOW.replace('value=6', 'value=60');
    const raced = await edit({ during: other });
    expect([raced.error.code, raced.text]).toEqual(['CONFLICT', other]);
    const same = await edit({ replies: [reply(FLOW)] });
    expect([same.data.status, same.asked.length, same.text]).toEqual(['unchanged', 0, FLOW]);
  });

  it('exits 3 and keeps the file when the edit never becomes valid', async () => {
    const bad = reply(FLOW.replace('std.math', 'std.nope'));
    const r = await edit({ replies: [bad, bad, bad] });
    expect([r.exit, r.data.status, r.text]).toEqual([3, 'invalid', FLOW]);
  });

  it('points out new access and lost comments', async () => {
    const fetching = FLOW.replace('# the two numbers\n', '').replace(
      '\na.out',
      'h(std.http) url="https://api.test/x" method=GET\n\na.out',
    );
    const r = await edit({ replies: [reply(fetching)] });
    expect(r.data.edit.newAccess).toContain('host api.test');
    // A new node is approved with its settings in view, not only its type.
    expect(r.asked[0]).toMatch(/\+ h \(std\.http\)[\s\S]*config\.url: "https:\/\/api\.test\/x"/);
    expect(r.data.edit.lostComments).toEqual(['# the two numbers']);
    expect(r.asked[0]).toMatch(/New access[\s\S]*host api\.test[\s\S]*Comments removed[\s\S]*the two numbers/);
  });

  it('moves a declared host along with the address', async () => {
    const file = `#fdl 1\nflow "F"\nh(std.http) url="https://old.test/x" method=GET $needs=\`{"net":["old.test","cdn.test"]}\`\n`;
    const r = await edit({ file, replies: [reply(file.replace('https://old', 'https://new'))] });
    expect(parseFlowFdl(r.text).flow.nodes[0]!.needs).toEqual({ net: ['new.test', 'cdn.test'] });
  });

  it('shows changes outside the nodes, such as a trigger or an input', async () => {
    const more = FLOW.replace(
      '\n# the',
      'input n=`{"type":"number"}`\ntrigger nightly kind=cron config=`{"expression":"0 0 * * *","timezone":"UTC"}`\n\n# the',
    );
    const r = await edit({ replies: [reply(more)] });
    expect(r.data.status).toBe('written');
    expect(r.data.edit.diff).toMatch(/inputs\.n:/);
    expect(r.data.edit.diff).toMatch(/triggers\.nightly:/);
  });
});

describe('likelySecrets', () => {
  const at = (line: string) => {
    const text = `#fdl 1\nflow "F"\n${line}\n`;
    return likelySecrets(parseFlowFdl(text).flow, text, stdRegistry());
  };
  it('finds keys by shape or by field name', () => {
    expect(at('h(std.http) url="https://x.test" headers=`{"Authorization":"Bearer abcdefghijklmnopqrst"}`')).toEqual([
      'h.headers.Authorization',
    ]);
    expect(at('h(std.http) url="https://me:hunter22@x.test/"')).toEqual(['h.url']);
    expect(at('# old key ghp_abcdefghijklmnopqrstuvwxyz\na(std.const) value=1')).toEqual(['line 3']);
  });
  it('leaves ordinary values, credential names, and placeholders alone', () => {
    expect(at('h(std.http) url="https://x.test/a" credential="my-long-credential"')).toEqual([]);
    expect(at('a(std.const) value=`{"token":"{{token}}","tokens":"12345678"}`')).toEqual([]);
    expect(at('a(std.const) value="risk-assessment-for-the-quarter"')).toEqual([]);
  });
});
