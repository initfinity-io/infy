// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import * as hn from '@initfinity/host-node';
import { describe, expect, it } from 'vitest';
import { chooseAi, describeAi, STANDARD_KEYS } from './ai-source.js';
import { testContext } from './testing.js';

interface Setup {
  env?: Record<string, string>;
  /** Scopes of a saved sign-in. */
  saved?: string[];
  expired?: boolean;
  /** What `GET /whoami` answers. */
  whoami?: { status: number; body: unknown };
  model?: string;
}

function setup(o: Setup = {}) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
  const api: string[] = [];
  const logs: string[] = [];
  const base = testContext({});
  const ctx = {
    ...base,
    env: o.env ?? {},
    log: (m: string) => void logs.push(m),
    llmFetch: async (url: string, init: { body: string; headers: Record<string, string> }) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      const reply = url.endsWith('/v1/messages')
        ? { content: [{ type: 'text', text: 'ok' }] }
        : { choices: [{ message: { content: 'ok' } }] };
      return new Response(JSON.stringify(reply), { status: 200 });
    },
    fetch: async (url: string | URL | Request) => {
      api.push(String(url instanceof Request ? url.url : url));
      return new Response(JSON.stringify(o.whoami?.body ?? {}), {
        status: o.whoami?.status ?? 500,
        headers: { 'content-type': 'application/json' },
      });
    },
    credentials: {
      load: async () =>
        o.saved
          ? {
              store: 'file',
              credential: {
                token: 'infy_saved',
                expiresAt: new Date(Date.now() + (o.expired ? -1 : 1) * 86_400_000).toISOString(),
                scopes: o.saved,
              },
            }
          : null,
      save: async () => 'file',
      remove: async () => true,
    },
  } as never as ReturnType<typeof testContext>;
  const choose = () => chooseAi(ctx, hn, o.model ? { model: o.model } : {});
  const ask = async () => {
    const s = await choose();
    await s.provider.complete({
      model: s.model,
      messages: [{ role: 'user', content: 'hi' }],
      ...(s.maxTokens ? { maxTokens: s.maxTokens } : {}),
    });
    return { s, call: calls[0]! };
  };
  return { choose, ask, calls, api, logs };
}
const whoami = (scopes: string[]) => ({
  status: 200,
  body: { userId: 'u', plan: 'pro', auth: 'token', token: { scopes } },
});
const SERVER = { INFY_LLM_BASE_URL: 'https://models.example.test/v1', INFY_LLM_MODEL: 'own', INFY_LLM_KEY: 'sk-own' };
const ANTHROPIC = { ANTHROPIC_API_KEY: 'sk-ant' };
const OPENAI = { OPENAI_API_KEY: 'sk-oai' };

describe('chooseAi: order', () => {
  it('uses INFY_LLM_* before a sign-in and a provider key', async () => {
    const { s, call } = await setup({ env: { ...SERVER, ...ANTHROPIC }, saved: ['ai:use'] }).ask();
    expect(s.kind).toBe('server');
    expect(call.url).toBe('https://models.example.test/v1/chat/completions');
    expect(call.headers.authorization).toBe('Bearer sk-own');
    expect(describeAi(s)).toBe('Using own via INFY_LLM_BASE_URL (models.example.test)');
  });

  it('uses the account before a provider key, marks the call as generation, and names no model', async () => {
    const { s, call } = await setup({ env: ANTHROPIC, saved: ['ai:use'] }).ask();
    expect(s.kind).toBe('account');
    expect(call.url).toBe('https://initfinity.io/api/cli/v1/llm/chat/completions');
    expect(call.body.kind).toBe('generate');
    expect(call.body).not.toHaveProperty('model');
    expect(describeAi(s)).toBe('Using your Initfinity account');
  });

  it('skips an account without ai:use', async () => {
    const { s, call } = await setup({ env: ANTHROPIC, saved: ['flows:read'] }).ask();
    expect(s.kind).toBe('key');
    expect(call.headers['x-api-key']).toBe('sk-ant');
  });

  it('skips an expired sign-in, and says so', async () => {
    const t = setup({ env: ANTHROPIC, saved: ['ai:use'], expired: true });
    expect((await t.choose()).kind).toBe('key');
    expect(t.logs.join()).toMatch(/expired/);
  });

  it('with nothing set up, says what to set', async () => {
    await expect(setup().choose()).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
      message: expect.stringMatching(/ANTHROPIC_API_KEY.*infy login.*INFY_LLM_BASE_URL/),
    });
  });
});

describe('chooseAi: INITFINITY_TOKEN', () => {
  const env = { INITFINITY_TOKEN: 'infy_env' };
  it('is used without asking the API when no provider key is set', async () => {
    const t = setup({ env });
    expect((await t.ask()).call.headers.authorization).toBe('Bearer infy_env');
    expect(t.api).toHaveLength(0);
  });

  it('beside a provider key is used only when the API says it has ai:use', async () => {
    const both = { ...env, ...ANTHROPIC };
    expect((await setup({ env: both, whoami: whoami(['ai:use']) }).choose()).kind).toBe('account');
    expect((await setup({ env: both, whoami: whoami(['flows:write']) }).choose()).kind).toBe('key');
    const refused = { status: 403, body: { error: { code: 'scope_missing', message: 'no' } } };
    expect((await setup({ env: both, whoami: refused }).choose()).kind).toBe('key');
  });
});

describe('chooseAi: provider keys', () => {
  it.each(STANDARD_KEYS.map((k) => [k.variable, k] as const))(
    '%s alone works, with its default model',
    async (_, k) => {
      const { s, call } = await setup({ env: { [k.variable]: 'sk-x' } }).ask();
      expect(call.url.startsWith(k.baseUrl)).toBe(true);
      expect(call.body.model).toBe(k.model);
      expect(describeAi(s)).toBe(`Using ${k.model} via ${k.variable}`);
    },
  );

  it('sends a reply limit to Anthropic and OpenRouter, which need one, and not to the others', async () => {
    expect((await setup({ env: ANTHROPIC }).ask()).call.body.max_tokens).toBe(16_000);
    expect((await setup({ env: { OPENROUTER_API_KEY: 'k' } }).ask()).call.body.max_tokens).toBe(8_000);
    expect((await setup({ env: OPENAI }).ask()).call.body).not.toHaveProperty('max_tokens');
  });

  it('refuses to guess between several', async () => {
    await expect(setup({ env: { ...ANTHROPIC, ...OPENAI } }).choose()).rejects.toMatchObject({
      code: 'USAGE_INVALID_VALUE',
      message: expect.stringMatching(/ANTHROPIC_API_KEY, OPENAI_API_KEY.*INFY_LLM_PROVIDER=anthropic \(or openai\)/),
    });
  });

  it('INFY_LLM_PROVIDER alone picks one, ahead of the account', async () => {
    const env = { ...ANTHROPIC, ...OPENAI, INFY_LLM_PROVIDER: 'openai' };
    const { s, call } = await setup({ env, saved: ['ai:use'] }).ask();
    expect(s.via).toBe('OPENAI_API_KEY');
    expect(call.headers.authorization).toBe('Bearer sk-oai');
  });

  it('INFY_LLM_PROVIDER without its key is an error, not another provider', async () => {
    await expect(setup({ env: { ...ANTHROPIC, INFY_LLM_PROVIDER: 'openai' } }).choose()).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
      message: expect.stringContaining('OPENAI_API_KEY'),
    });
  });

  it('an unknown INFY_LLM_PROVIDER lists the ones there are', async () => {
    await expect(setup({ env: { INFY_LLM_PROVIDER: 'nope' } }).choose()).rejects.toMatchObject({
      message: expect.stringContaining('anthropic, openai, gemini, openrouter'),
    });
  });

  it('sends a key set beside its own base URL to that address, and shows the host', async () => {
    const env = { ...OPENAI, OPENAI_BASE_URL: 'https://gateway.example.test/v1' };
    const { s, call } = await setup({ env }).ask();
    expect(call.url).toBe('https://gateway.example.test/v1/chat/completions');
    expect(s.via).toBe('OPENAI_API_KEY (gateway.example.test)');
    await expect(setup({ env: { ...OPENAI, OPENAI_BASE_URL: 'gateway' } }).choose()).rejects.toMatchObject({
      message: expect.stringContaining('OPENAI_BASE_URL'),
    });
  });

  it('an empty variable counts as not set', async () => {
    const env = { ...ANTHROPIC, OPENAI_API_KEY: '', INFY_LLM_MODEL: ' ' };
    expect((await setup({ env }).choose()).via).toBe('ANTHROPIC_API_KEY');
  });
});

describe('chooseAi: model and half a setup', () => {
  it('the model option wins for a server, an account, and a key', async () => {
    for (const o of [{ env: SERVER }, { saved: ['ai:use'] }, { env: ANTHROPIC }])
      expect((await setup({ ...o, model: 'picked' }).ask()).call.body.model).toBe('picked');
  });

  it('half an INFY_LLM_* setup is an error even when a key could serve', async () => {
    await expect(setup({ env: { ...ANTHROPIC, INFY_LLM_KEY: 'k' } }).choose()).rejects.toMatchObject({
      message: expect.stringMatching(/^INFY_LLM_BASE_URL is not set/),
    });
    await expect(
      setup({ env: { ...ANTHROPIC, INFY_LLM_BASE_URL: SERVER.INFY_LLM_BASE_URL } }).choose(),
    ).rejects.toMatchObject({ message: expect.stringMatching(/^INFY_LLM_MODEL is not set/) });
  });

  it('INFY_LLM_PROVIDER=anthropic needs only a key and a model', async () => {
    const env = { INFY_LLM_PROVIDER: 'anthropic', INFY_LLM_KEY: 'k', INFY_LLM_MODEL: 'm' };
    const { s, call } = await setup({ env }).ask();
    expect(call.url).toBe('https://api.anthropic.com/v1/messages');
    expect(describeAi(s)).toBe('Using m via INFY_LLM_KEY');
  });

  it('knows a server on this machine, which gets more time', async () => {
    const at = async (INFY_LLM_BASE_URL: string) =>
      (await setup({ env: { ...SERVER, INFY_LLM_BASE_URL } }).choose()).local;
    expect(await at('http://localhost:11434/v1')).toBe(true);
    expect(await at(SERVER.INFY_LLM_BASE_URL)).toBeUndefined();
  });

  it('never puts a key in what it prints', async () => {
    for (const env of [SERVER, ANTHROPIC, OPENAI, { INITFINITY_TOKEN: 'sk-token' }])
      expect(describeAi(await setup({ env }).choose())).not.toMatch(/sk-/);
  });
});
