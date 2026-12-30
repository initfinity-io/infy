// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { apiRequest, type Credential, resolveApiUrl, resolveCredential } from './api.js';
import type { CommandContext } from './define.js';
import { CliError } from './errors.js';
import { commandProvider } from './llm-command.js';
import { hostOf } from './host-needs.js';
import { accountProvider, type HostPkg, isLoopback, llmFromEnv, type Provider } from './local-host.js';
import { msg } from './run-messages.js';

type Env = CommandContext['env'];

/** The AI a command uses on the user's behalf, and how to say so. */
export interface AiSource {
  kind: 'command' | 'server' | 'account' | 'key';
  provider: Provider;
  /** The model to ask for. Empty when the service or the command picks. */
  model: string;
  /** Where it comes from, safe to print: a variable name and at most a host, never a key. */
  via: string;
  /** The reply limit to send. Only where the service needs one; elsewhere the server's own limit applies. */
  maxTokens?: number;
  /** It runs on this machine, where a model may run on the CPU and take minutes. */
  local?: boolean;
}

interface StandardKey {
  id: string;
  variable: string;
  /** The variable the provider's own SDK reads for another address. A key set beside it belongs to that address. */
  baseVariable?: string;
  baseUrl: string;
  model: string;
  maxTokens?: number;
}

/** Enough for a large flow. The Messages API requires a limit. */
const REPLY_LIMIT = 16_000;
/** OpenRouter refuses a call when the balance does not cover the longest reply allowed, so a lower limit works on a small balance. */
const OPENROUTER_REPLY_LIMIT = 8_000;

/** The well-known provider keys, with the model used when none is named. Review the models each release. */
export const STANDARD_KEYS: readonly StandardKey[] = [
  {
    id: 'anthropic',
    variable: 'ANTHROPIC_API_KEY',
    baseVariable: 'ANTHROPIC_BASE_URL',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-5-6',
    maxTokens: REPLY_LIMIT,
  },
  {
    id: 'openai',
    variable: 'OPENAI_API_KEY',
    baseVariable: 'OPENAI_BASE_URL',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-6.2-sol',
  },
  {
    id: 'gemini',
    variable: 'GEMINI_API_KEY',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-helium',
  },
  {
    id: 'openrouter',
    variable: 'OPENROUTER_API_KEY',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'anthropic/claude-sonnet-5.6',
    maxTokens: OPENROUTER_REPLY_LIMIT,
  },
];

const read = (env: Env, name: string): string | undefined => env[name]?.trim() || undefined;

function fromKey(ctx: CommandContext & { llmFetch?: unknown }, hn: HostPkg, k: StandardKey, model?: string): AiSource {
  const custom = k.baseVariable ? read(ctx.env, k.baseVariable) : undefined;
  const baseUrl = custom ?? k.baseUrl;
  const host = /^https?:\/\//i.test(baseUrl) ? hostOf(baseUrl) : undefined;
  if (host === undefined)
    throw new CliError('USAGE_INVALID_VALUE', msg('ai.badBase', { variable: k.baseVariable ?? k.variable }));
  const options = {
    baseUrl,
    apiKey: read(ctx.env, k.variable),
    allowPrivate: ctx.env.INFY_LLM_ALLOW_PRIVATE === '1' || isLoopback(host),
    ...(ctx.llmFetch ? { fetch: ctx.llmFetch as typeof fetch } : {}),
  };
  return {
    kind: 'key',
    provider: k.id === 'anthropic' ? hn.anthropicMessages(options) : hn.openAiCompatible(options),
    model: model ?? k.model,
    via: custom ? `${k.variable} (${host})` : k.variable,
    ...(k.maxTokens ? { maxTokens: k.maxTokens } : {}),
  };
}

/** The command the user named to answer prompts. It is the whole setup, so any other setting beside it is a contradiction. */
function fromCommand(ctx: CommandContext, modelFlag?: string): AiSource | undefined {
  const command = read(ctx.env, 'INFY_LLM_COMMAND');
  if (!command) return undefined;
  const others = ['INFY_LLM_PROVIDER', 'INFY_LLM_BASE_URL', 'INFY_LLM_MODEL', 'INFY_LLM_KEY'].filter((v) =>
    read(ctx.env, v),
  );
  if (others.length)
    throw new CliError('USAGE_INVALID_VALUE', msg('ai.command.conflict', { others: others.join(', ') }));
  if (modelFlag) throw new CliError('USAGE_INVALID_VALUE', msg('ai.command.model'), { pointer: '--model' });
  const { provider, name } = commandProvider(command, ctx.env);
  // The arguments are not shown: they can hold a key.
  return { kind: 'command', provider, model: '', via: `INFY_LLM_COMMAND (${name})`, local: true };
}

/** What the `INFY_LLM_*` variables ask for, or undefined when none is set. Half a setup is an error, never a fall-through. */
function fromInfyEnv(
  ctx: CommandContext & { llmFetch?: unknown },
  hn: HostPkg,
  modelFlag?: string,
): AiSource | undefined {
  const id = read(ctx.env, 'INFY_LLM_PROVIDER');
  const key = read(ctx.env, 'INFY_LLM_KEY');
  const base = read(ctx.env, 'INFY_LLM_BASE_URL');
  const envModel = read(ctx.env, 'INFY_LLM_MODEL');
  if (!id && !key && !base && !envModel) return undefined;
  const model = modelFlag ?? envModel;
  if (id && !STANDARD_KEYS.some((k) => k.id === id))
    throw new CliError(
      'USAGE_INVALID_VALUE',
      msg('ai.badProvider', { value: id, ids: STANDARD_KEYS.map((k) => k.id).join(', ') }),
    );
  // A provider named on its own chooses among the standard keys.
  const named = !key && !base ? STANDARD_KEYS.find((k) => k.id === id) : undefined;
  if (named) {
    if (!read(ctx.env, named.variable))
      throw new CliError('AUTH_REQUIRED', msg('ai.noKey', { id: named.id, variable: named.variable }), {
        hint: `Set ${named.variable}, or unset INFY_LLM_PROVIDER.`,
      });
    return fromKey(ctx, hn, named, model);
  }
  const anthropic = id === 'anthropic';
  if (!base && !anthropic)
    throw new CliError('USAGE_INVALID_VALUE', msg('ai.partial', { missing: 'INFY_LLM_BASE_URL' }));
  if (!model) throw new CliError('USAGE_INVALID_VALUE', msg('ai.partial', { missing: 'INFY_LLM_MODEL' }));
  const host = base ? hostOf(base) : undefined;
  if (base && host === undefined)
    throw new CliError('USAGE_INVALID_VALUE', msg('ai.badBase', { variable: 'INFY_LLM_BASE_URL' }));
  const env = {
    INFY_LLM_MODEL: model,
    INFY_LLM_PROVIDER: id,
    INFY_LLM_KEY: key,
    INFY_LLM_BASE_URL: base,
    INFY_LLM_ALLOW_PRIVATE: ctx.env.INFY_LLM_ALLOW_PRIVATE,
  };
  const server = llmFromEnv(env, hn, ctx.llmFetch);
  if (!server) return undefined;
  return {
    kind: 'server',
    provider: server.provider,
    model,
    via: host ? `INFY_LLM_BASE_URL (${host})` : 'INFY_LLM_KEY',
    ...(host && isLoopback(host) ? { local: true } : {}),
    ...(anthropic ? { maxTokens: REPLY_LIMIT } : {}),
  };
}

/**
 * The sign-in, when it may make model calls. A saved one says so itself. `INITFINITY_TOKEN` does not, so with a provider key
 * also set (`hasKey`) the API is asked; without one the token is used and the service answers for itself.
 */
async function usableAccount(ctx: CommandContext, apiUrl: string, hasKey: boolean): Promise<Credential | undefined> {
  let cred: Credential;
  try {
    cred = await resolveCredential(ctx, apiUrl);
  } catch (e) {
    if (!(e instanceof CliError) || e.code !== 'AUTH_REQUIRED') throw e;
    if (/expired/.test(e.message)) ctx.log(`warning: ${msg('ai.expired')}`);
    return undefined;
  }
  if (cred.scopes) return cred.scopes.includes('ai:use') ? cred : undefined;
  if (!hasKey) return cred;
  try {
    const { data } = await apiRequest(ctx, apiUrl, 'get', '/whoami', { token: cred.token });
    return data.token?.scopes?.includes('ai:use') ? cred : undefined;
  } catch (e) {
    if (e instanceof CliError && e.code === 'AUTH_REQUIRED') return undefined;
    throw e;
  }
}

/**
 * Picks the AI for a command that asks a model on the user's behalf: `INFY_LLM_COMMAND`, the other `INFY_LLM_*`, then the signed-in account when it has
 * `ai:use`, then the one standard provider key that is set. Several keys is an error, because a guess could bill the wrong one.
 * Everything comes from the environment and the sign-in, never from a file in the project. `run` does not use this: a flow may
 * be untrusted, so it keeps its explicit setup (`localHostOptions`).
 */
export async function chooseAi(
  ctx: CommandContext & { llmFetch?: unknown },
  hn: HostPkg,
  options: { model?: string } = {},
): Promise<AiSource> {
  const own = fromCommand(ctx, options.model) ?? fromInfyEnv(ctx, hn, options.model);
  if (own) return own;

  const keys = STANDARD_KEYS.filter((k) => read(ctx.env, k.variable));
  const apiUrl = resolveApiUrl(ctx);
  const cred = await usableAccount(ctx, apiUrl, keys.length > 0);
  if (cred)
    return {
      kind: 'account',
      // `kind` tells the service this is flow generation, whose prompt carries the node list and so gets a larger input limit.
      provider: accountProvider(ctx, hn, apiUrl, cred.token, { kind: 'generate' }),
      model: options.model ?? '',
      via: 'your Initfinity account',
    };

  const [first, ...rest] = keys;
  if (!first)
    throw new CliError('AUTH_REQUIRED', msg('ai.none', { keys: STANDARD_KEYS.map((k) => k.variable).join(', ') }), {
      hint: 'Set one of these up, then run the command again.',
    });
  if (rest.length)
    throw new CliError(
      'USAGE_INVALID_VALUE',
      msg('ai.several', {
        keys: keys.map((k) => k.variable).join(', '),
        first: first.id,
        rest: rest.map((k) => k.id).join(', '),
      }),
      { hint: 'Set INFY_LLM_PROVIDER to the provider to use.' },
    );
  return fromKey(ctx, hn, first, options.model);
}

/** One line for people: which model, and whose. */
export const describeAi = (s: Pick<AiSource, 'model' | 'via'>): string =>
  s.model ? `Using ${s.model} via ${s.via}` : `Using ${s.via}`;
