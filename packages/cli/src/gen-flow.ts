// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import type { Flow } from '@initfinity/flow-schema';
import type { Registry } from '@initfinity/runtime';
import type { AiSource } from './ai-source.js';
import { checkV1, type V1Diagnostic } from './check-v1.js';
import { CliError } from './errors.js';
import { genRepairPrompt } from './gen-prompt.js';
import { afterRepair, type Example, extractExample, type Verification, verifyRepairPrompt } from './gen-verify.js';
import { HOST_NOT_DECLARED, typedHost } from './host-needs.js';
import { msg } from './run-messages.js';

/** Repair rounds after the first reply. */
export const MAX_REPAIRS = 2;
/** The longest one model call may take. */
const CALL_TIMEOUT_MS = 180_000;
const LOCAL_TIMEOUT_MS = 600_000;
/** Real tokenizers give about 3.5 characters a token for this prompt; a count this far below that means part of it was dropped. */
const CHARS_PER_TOKEN_CUT = 6;

type Message = { role: 'system' | 'user' | 'assistant'; content: string };

export interface Generated {
  /** The last reply's flow text, valid or not. */
  fdl: string;
  /** Set only when there are no errors. */
  flow?: Flow;
  diagnostics: V1Diagnostic[];
  repairs: number;
  /** Set when the flow was tried on an example. */
  verification?: Verification;
  /** The model that answered, when the service says. */
  model?: string;
  /** Summed over the calls; absent when the service reports none. */
  usage?: { inputTokens: number; outputTokens: number };
}

/** The flow text in a reply: the last complete `<fdl>` block, else a fenced block, else a reply that is only FDL. */
export function extractFdl(reply: string): string | undefined {
  const tagged = [...reply.matchAll(/<fdl>((?:(?!<fdl>)[\s\S])*?)<\/fdl>/g)].at(-1)?.[1];
  const text = (tagged ?? reply).trim();
  const fenced = /^```[a-z]*[ \t]*\n((?:#fdl|flow\s+")[\s\S]*?)\n```/m.exec(text)?.[1];
  const fdl = fenced ?? (tagged !== undefined || /^(?:#fdl\s|flow\s+")/.test(text) ? text : undefined);
  return fdl?.trim() ? `${fdl.trim()}\n` : undefined;
}

/**
 * Writes the host of each node that uses the network into its `needs`, from the address typed into it. Such a node cannot run
 * until the flow declares the host, and declaring it puts the host in the plan, where the user sees it before running anything.
 * `unknown` lists the nodes whose address arrives on an edge or from a secret, so only the user can say.
 */
export function declareHosts(
  flow: Flow,
  registry: Registry,
  fixed: Readonly<Record<string, readonly string[]>>,
  before?: Flow,
): { flow: Flow; unknown: string[] } {
  const unknown: string[] = [];
  const nodes = flow.nodes.map((n) => {
    if (!registry.resolve(n.type)?.manifest.needs?.includes('net')) return n;
    // A model node with its own key declares its endpoint itself; without one it uses the platform model.
    if (n.type === 'std.llm') return n;
    const host = typedHost(n);
    const declared = n.needs?.net;
    if (declared?.length) {
      // An edit that changed the address leaves the old host declared: the node would fail, and could still reach the old one.
      const was = before?.nodes.find((b) => b.id === n.id);
      const old = was && typedHost(was);
      if (!host || !old || host === old || !declared.includes(old)) return n;
      return { ...n, needs: { ...n.needs, net: [...new Set(declared.map((h) => (h === old ? host : h)))] } };
    }
    const net = fixed[n.type] ?? (host ? [host] : undefined);
    if (!net) {
      unknown.push(n.id);
      return n;
    }
    return { ...n, needs: { ...n.needs, net: [...net] } };
  });
  return { flow: { ...flow, nodes }, unknown };
}

/** A provider failure as the error the CLI reports. The provider's message never holds the key. */
function callError(e: unknown, via: string): CliError {
  if (e instanceof CliError) return e;
  const message = `${e instanceof Error ? e.message : String(e)} (${via})`;
  const status = Number(/answered (\d{3})/.exec(message)?.[1]);
  if (status === 401 || status === 403)
    return new CliError('AUTH_REQUIRED', message, { hint: msg('gen.refused'), cause: e });
  if (status === 402) return new CliError('RATE_LIMITED', message, { hint: msg('gen.noCredit'), cause: e });
  if (status === 429) return new CliError('RATE_LIMITED', message, { hint: msg('gen.limited'), cause: e });
  if (status >= 400 && status < 500)
    return new CliError('USAGE_INVALID_VALUE', message, { hint: msg('gen.rejected'), cause: e });
  if ((e as { code?: unknown })?.code === 'net-error') return new CliError('NETWORK', message, { cause: e });
  return new CliError('AI_REPLY', message, { cause: e });
}

/**
 * Asks for a flow, checks it as `infy check` does, and sends what is wrong back for repair until it is valid or the rounds are
 * used up. Each round carries the request, the latest attempt, and its problems, so its cost does not grow. The model gets no
 * tools: its reply is only ever read as FDL.
 */
export async function generateFlow(o: {
  ai: AiSource;
  system: string;
  request: string;
  log: (message: string) => void;
  signal?: AbortSignal;
  /** Tries a valid flow on an example: the user's, else the one in the reply. A wrong result gets one repair of its own. */
  verify?: { user?: Example; run: (flow: Flow, example: Example | undefined) => Promise<Verification> };
}): Promise<Generated> {
  const base: Message[] = [
    { role: 'system', content: o.system },
    { role: 'user', content: o.request },
  ];
  let messages = base;
  let model: string | undefined;
  let usage: Generated['usage'];
  let warnedCut = false;
  let example: Example | undefined;
  let missed = false;
  const limit = o.ai.local ? LOCAL_TIMEOUT_MS : CALL_TIMEOUT_MS;
  for (let repairs = 0; ; repairs++) {
    const timeout = AbortSignal.timeout(limit);
    let reply: Awaited<ReturnType<AiSource['provider']['complete']>>;
    try {
      reply = await o.ai.provider.complete({
        model: o.ai.model,
        messages,
        ...(o.ai.maxTokens ? { maxTokens: o.ai.maxTokens } : {}),
        signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout,
      });
    } catch (e) {
      if (o.signal?.aborted) throw new CliError('AI_REPLY', msg('gen.canceled'), { hint: msg('gen.nothingWritten') });
      if (timeout.aborted)
        throw new CliError('NETWORK', msg('gen.timeout', { minutes: limit / 60_000 }), {
          hint: msg('gen.timeoutHint'),
        });
      throw callError(e, o.ai.via);
    }
    model = reply.model ?? model;
    if (reply.usage)
      usage = {
        inputTokens: (usage?.inputTokens ?? 0) + reply.usage.inputTokens,
        outputTokens: (usage?.outputTokens ?? 0) + reply.usage.outputTokens,
      };
    // Some local servers drop the start of a prompt that does not fit, without an error, and the model then guesses the format.
    const chars = messages.reduce((n, m) => n + m.content.length, 0);
    if (!warnedCut && reply.usage?.inputTokens && reply.usage.inputTokens < chars / CHARS_PER_TOKEN_CUT) {
      warnedCut = true;
      o.log(`warning: ${msg('gen.promptCut', { tokens: reply.usage.inputTokens })}`);
    }
    const cut = reply.finishReason === 'length' || reply.finishReason === 'max_tokens';
    const fdl = extractFdl(reply.text);
    // A cut-off reply can still parse, as a flow with its end missing, so only a closed block counts.
    if (cut && !reply.text.includes('</fdl>'))
      throw new CliError('AI_REPLY', msg('gen.cutOff'), {
        hint: msg(o.ai.kind === 'account' ? 'gen.cutOffAccount' : 'gen.cutOffHint'),
      });
    if (!fdl) throw new CliError('AI_REPLY', msg('gen.noFlow'));

    const checked = await checkV1(fdl, '.fdl', true);
    // `declareHosts` writes the hosts in afterwards, so the model is not asked to.
    const diagnostics = checked.diagnostics.filter((d) => d.code !== HOST_NOT_DECLARED);
    if (checked.flow && checked.flow.nodes.length === 0)
      diagnostics.push({ severity: 'error', code: 'empty-flow', message: msg('gen.empty'), line: 1, column: 1 });
    const errors = diagnostics.filter((d) => d.severity === 'error');
    const done = {
      fdl,
      diagnostics,
      repairs,
      ...(model ? { model } : {}),
      ...(usage ? { usage } : {}),
    };
    const max = MAX_REPAIRS + (missed ? 1 : 0);
    let ask: string;
    if (!errors.length && checked.flow) {
      if (!o.verify) return { ...done, flow: checked.flow };
      const first = example;
      example = o.verify.user ?? extractExample(reply.text) ?? first;
      o.log(msg('gen.verify.running'));
      const verification = afterRepair(await o.verify.run(checked.flow, example), first);
      if (o.signal?.aborted) throw new CliError('AI_REPLY', msg('gen.canceled'), { hint: msg('gen.nothingWritten') });
      if (verification.result !== 'mismatched' || missed) return { ...done, flow: checked.flow, verification };
      missed = true;
      o.log(msg('gen.verify.repairing'));
      ask = verifyRepairPrompt(verification);
    } else {
      if (repairs >= max) return done;
      o.log(msg('gen.repairing', { count: errors.length, round: repairs + 1, max }));
      ask = genRepairPrompt(errors);
    }
    messages = [...base, { role: 'assistant', content: reply.text }, { role: 'user', content: ask }];
  }
}
