// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import type { Flow } from '@initfinity/flow-schema';
import type { CommandContext } from './define.js';
import { stable } from './flowdiff.js';
import { runInputs } from './input-check.js';
import { compileLocal, errorText, runError } from './local-run.js';
import { msg } from './run-messages.js';

/** The longest a trial run may take. */
export const VERIFY_MS = 10_000;

type Values = Record<string, unknown>;
export interface Example {
  from: 'user' | 'model';
  input: Values;
  expect: Values;
}

export type NotVerifiedReason =
  | 'no-example'
  | 'nothing-to-compare'
  | 'permission'
  | 'waits'
  | 'time-limit'
  | 'example-changed';

export interface Verification {
  result: 'matched' | 'mismatched' | 'not-verified';
  example?: Example;
  /** What the flow's declared outputs were. */
  outputs: Values;
  reason?: NotVerifiedReason;
  /** What differed or failed, or what stopped the run. */
  details: string[];
  /** The last value of every `node.port`, for the repair request. */
  ports: Values;
}

export const isValues = (v: unknown): v is Values => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The example in a reply: the last `<example>` block, when it holds the JSON asked for. */
export function extractExample(reply: string): Example | undefined {
  const text = [...reply.matchAll(/<example>((?:(?!<example>)[\s\S])*?)<\/example>/g)].at(-1)?.[1];
  if (!text) return undefined;
  try {
    const v: unknown = JSON.parse(text.trim().replace(/^```[a-z]*\s*|\s*```$/g, ''));
    if (!isValues(v)) return undefined;
    const { input = {}, expect = {} } = v;
    return isValues(input) && isValues(expect) ? { from: 'model', input, expect } : undefined;
  } catch {
    return undefined;
  }
}

/** Equal as JSON, with room for floating point: 0.1 + 0.2 matches 0.3. */
export function matches(want: unknown, got: unknown): boolean {
  if (typeof want === 'number' && typeof got === 'number')
    return want === got || Math.abs(want - got) <= 1e-9 * Math.max(1, Math.abs(want), Math.abs(got));
  if (Array.isArray(want))
    return Array.isArray(got) && want.length === got.length && want.every((w, i) => matches(w, got[i]));
  if (isValues(want)) {
    const keys = Object.keys(want);
    return (
      isValues(got) &&
      keys.length === Object.keys(got).length &&
      keys.every((k) => Object.hasOwn(got, k) && matches(want[k], got[k]))
    );
  }
  return want === got;
}

const show = (v: unknown): string => {
  const s = v === undefined ? '(nothing)' : JSON.stringify(v);
  return s.length > 300 ? `${s.slice(0, 300)}...` : s;
};

/**
 * Runs a flow on an example with nothing allowed: no network, files, credentials, models, or MCP servers. Nothing is granted
 * to make it pass, and the run is not stored.
 */
export async function verifyFlow(
  ctx: CommandContext,
  flow: Flow,
  example: Example | undefined,
  limitMs = VERIFY_MS,
): Promise<Verification> {
  const done = (
    result: Verification['result'],
    more: Partial<Pick<Verification, 'reason' | 'details' | 'outputs' | 'ports'>> = {},
  ): Verification => ({ result, ...(example ? { example } : {}), outputs: {}, details: [], ports: {}, ...more });
  if (!example) return done('not-verified', { reason: 'no-example' });

  const [rt, hn] = await Promise.all([import('@initfinity/runtime'), import('@initfinity/host-node')]);
  // Without the environment, so stored INFY_CRED_ values are out of reach.
  const { host, plan, errors } = await compileLocal({ ...ctx, env: {} }, flow, {
    allowNet: [],
    allowFs: [],
    allowLlm: false,
  });
  try {
    if (!plan) {
      const details = [...new Set(errors.map((d) => (d.code === 'IF1201' ? d.message : errorText(d))))];
      return errors.some((d) => d.code === 'IF1201')
        ? done('not-verified', { reason: 'permission', details })
        : done('mismatched', { details });
    }
    const checked = runInputs(rt, flow, example.input);
    if (!checked.ok) return done('mismatched', { details: checked.diagnostics.map((d) => d.message) });

    const run = await hn.runFlow(plan, host, {
      runId: 'verify',
      ...(Object.keys(checked.inputs).length ? { inputs: checked.inputs } : {}),
    });
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      run.cancel('run-timeout');
    }, limitMs);
    const stop = () => run.cancel('user');
    if (ctx.signal?.aborted) stop();
    ctx.signal?.addEventListener('abort', stop, { once: true });
    const r = await run.done.finally(() => {
      clearTimeout(timer);
      ctx.signal?.removeEventListener('abort', stop);
    });

    const ports = r.state.outputs as Values;
    const { outputs, problems } = rt.flowOutputs(flow, ports as never);
    const seen = { outputs: outputs as Values, ports };
    if (late) return done('not-verified', { ...seen, reason: 'time-limit' });
    // An error edge can hide a refusal, and the result is then not what the flow does when allowed.
    const refused = r.events.flatMap((e) => {
      const err = e.type === 'NodeFailed' ? (e as { error?: { message?: string; data?: unknown } }).error : undefined;
      return isValues(err?.data) && err.data.grant !== undefined ? [String(err.message)] : [];
    });
    if (refused.length) return done('not-verified', { ...seen, reason: 'permission', details: refused });
    if (r.status === 'suspended') return done('not-verified', { ...seen, reason: 'waits' });
    const failure = runError(r);
    if (r.status !== 'succeeded')
      return done('mismatched', {
        ...seen,
        details: [failure ? `${failure.node} failed: ${failure.message}` : `The run ended as ${r.status}.`],
      });
    const details = [
      ...problems,
      ...Object.entries(example.expect).flatMap(([name, want]) => {
        const got = Object.hasOwn(outputs, name) ? outputs[name] : undefined;
        return matches(want, got) ? [] : [`${name}: expected ${show(want)}, got ${show(got)}`];
      }),
    ];
    if (details.length) return done('mismatched', { ...seen, details });
    if (!Object.keys(example.expect).length) return done('not-verified', { ...seen, reason: 'nothing-to-compare' });
    return done('matched', seen);
  } finally {
    host.dispose();
  }
}

/**
 * The result after a repair. A model that changed its own example after seeing the outputs has only described its flow, so a
 * match then proves nothing.
 */
export function afterRepair(now: Verification, first: Example | undefined): Verification {
  if (now.result !== 'matched' || !first || now.example?.from !== 'model') return now;
  const same = stable([first.input, first.expect]) === stable([now.example.input, now.example.expect]);
  return same ? now : { ...now, result: 'not-verified', reason: 'example-changed' };
}

const names = (v: Values): string =>
  Object.entries(v)
    .map(([k, x]) => `\`${k}\` (${x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x})`)
    .join(', ') || 'none';

/**
 * What the model is told when its flow will be tried. The user's own expected values are held back until one is missed, so the
 * flow cannot be written around them.
 */
export function verifyRequest(user: Example | undefined): string {
  if (user)
    return `\n\nThe flow will be tried on an example. Declare exactly these flow inputs: ${names(user.input)}. Declare at least these flow outputs: ${names(user.expect)}.`;
  return `

The flow will be tried on an example that you write. After </fdl>, add:
<example>{"input": {"<flow input>": <value>}, "expect": {"<flow output>": <value>}}</example>
- Use the names of the flow's declared inputs and outputs. Declare an output for the result.
- Work out the expected values from the request, not from the flow you wrote. Pick values that would expose a mistake: 2 and 2 give 4 whether added or multiplied.
- Leave out an output you cannot know in advance, such as a random number, the time, or a reply from the network. \`{}\` is fine.`;
}

const MAX_PORTS = 30;

export function verifyRepairPrompt(v: Verification): string {
  const ports = Object.entries(v.ports);
  const lines = ports.slice(0, MAX_PORTS).map(([k, x]) => `- ${k.replace(/^__input\./, '$input.')} = ${show(x)}`);
  if (ports.length > MAX_PORTS) lines.push(`- and ${ports.length - MAX_PORTS} more`);
  const own =
    v.example?.from === 'model'
      ? 'Send the same example again after it. Change the example only if it does not follow from the request.'
      : 'The example comes from the user and is right. Solve the general request; do not write the expected values into the flow.';
  return `The flow is valid, but it did not give the expected result.
Input: ${JSON.stringify(v.example?.input ?? {})}
Expected: ${JSON.stringify(v.example?.expect ?? {})}
Problems:
${v.details.map((d) => `- ${d}`).join('\n')}
${lines.length ? `Last value of each port:\n${lines.join('\n')}\n` : ''}
Correct the flow and send the whole flow again between <fdl> and </fdl>. ${own}`;
}

/** The result as a person reads it. */
export function describeVerification(v: Omit<Verification, 'ports'>): string[] {
  const head =
    v.result === 'matched'
      ? msg(v.example?.from === 'user' ? 'gen.verify.matchedUser' : 'gen.verify.matchedModel')
      : v.result === 'mismatched'
        ? msg(v.example?.from === 'user' ? 'gen.verify.mismatchedUser' : 'gen.verify.mismatchedModel')
        : msg(`gen.verify.${v.reason ?? 'no-example'}`);
  const values = (label: string, x: Values) => (Object.keys(x).length ? [`  ${label}: ${show(x)}`] : []);
  return [
    head,
    ...(v.example ? [...values('input', v.example.input), ...values('expected', v.example.expect)] : []),
    ...values('output', v.outputs),
    ...v.details.map((d) => `  ${d}`),
  ];
}
