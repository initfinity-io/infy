// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import path from 'node:path';
import { parseFlowFdl, writeFlowFdl } from '@initfinity/fdl';
import type { Registry } from '@initfinity/runtime';
import { z } from 'zod/v4';
import { chooseAi, describeAi } from '../ai-source.js';
import { checkV1 } from '../check-v1.js';
import { type CommandContext, defineCommand } from '../define.js';
import { CliError } from '../errors.js';
import { diffFlows, renderDiff } from '../flowdiff.js';
import { editRequest, flowForModel, keepIdentity, likelySecrets, lostComments, newAccess } from '../gen-edit.js';
import { declareHosts, generateFlow } from '../gen-flow.js';
import { genSystemPrompt } from '../gen-prompt.js';
import { describeVerification, type Example, isValues, verifyFlow, verifyRequest } from '../gen-verify.js';
import { HOST_NOT_DECLARED } from '../host-needs.js';
import { planFlowV1 } from '../plan-v1.js';
import { msg } from '../run-messages.js';
import { jsonArg } from '../v1-flow.js';

const output = z.object({
  path: z.string(),
  /** Only `written` saved something at `path`. `invalid`: errors were left. `mismatched`: --verify gave another result than expected. For an edit, `unchanged`, or `declined` by the user. */
  status: z.enum(['written', 'invalid', 'mismatched', 'unchanged', 'declined']),
  /** Where an invalid flow was kept, with --keep-invalid. */
  kept: z.string().optional(),
  ai: z.object({ via: z.string(), model: z.string().optional() }),
  repairs: z.number(),
  usage: z.object({ inputTokens: z.number(), outputTokens: z.number() }).optional(),
  nodes: z.array(z.object({ id: z.string(), type: z.string() })),
  /** What --verify found. */
  verification: z
    .object({
      result: z.enum(['matched', 'mismatched', 'not-verified']),
      /** `from` says whose example it is. The model's own can share the flow's mistake. */
      example: z
        .object({
          from: z.enum(['user', 'model']),
          input: z.record(z.string(), z.unknown()),
          expect: z.record(z.string(), z.unknown()),
        })
        .optional(),
      outputs: z.record(z.string(), z.unknown()),
      reason: z
        .enum(['no-example', 'nothing-to-compare', 'permission', 'waits', 'time-limit', 'example-changed'])
        .optional(),
      details: z.array(z.string()),
    })
    .optional(),
  /** What --edit changed. */
  edit: z
    .object({
      diff: z.string(),
      /** Permissions, hosts, credentials and MCP servers the flow did not have before. */
      newAccess: z.array(z.string()),
      lostComments: z.array(z.string()),
      /** True when the user was shown the edit and said yes; false with --yes. */
      approved: z.boolean(),
    })
    .optional(),
  /** What the flow may do when it runs. */
  needs: z.array(z.string()),
  hosts: z.array(z.string()),
  credentials: z.array(z.string()),
  diagnostics: z.array(
    z.object({
      severity: z.enum(['error', 'warning']),
      code: z.string(),
      message: z.string(),
      line: z.number(),
      column: z.number(),
      nodeId: z.string().optional(),
    }),
  ),
});

/** Model text on a terminal: control characters go, so a reply cannot move the cursor or write escape sequences. */
const plain = (s: string): string => s.replace(/\p{Cc}/gu, ' ');

type Edit = NonNullable<z.infer<typeof output>['edit']>;

/** An edit as a person should see it before saying yes. */
const showEdit = (e: Edit): string =>
  [
    ...e.diff.split('\n').map(plain),
    ...(e.newAccess.length ? ['New access', ...e.newAccess.map((x) => `  ! ${plain(x)}`)] : []),
    ...(e.lostComments.length ? ['Comments removed', ...e.lostComments.map((x) => `  - ${plain(x)}`)] : []),
  ].join('\n');

const showVerification = (v: z.infer<typeof output>['verification']): string[] =>
  v ? describeVerification(v).map(plain) : [];

/** The user's own example, from --input and --expect. */
async function readExample(ctx: CommandContext, given?: string, expect?: string): Promise<Example | undefined> {
  if (expect === undefined) {
    if (given === undefined) return undefined;
    throw new CliError('USAGE_INVALID_VALUE', msg('gen.verify.noExpect'), { pointer: '--input' });
  }
  const read = async (text: string, flag: string) => {
    const v: unknown = await jsonArg(ctx, text, flag);
    if (!isValues(v) || (flag === '--expect' && !Object.keys(v).length))
      throw new CliError('USAGE_INVALID_VALUE', msg('gen.verify.notObject', { flag }), { pointer: flag });
    return v;
  };
  return {
    from: 'user',
    input: given === undefined ? {} : await read(given, '--input'),
    expect: await read(expect, '--expect'),
  };
}

/** Reads and vets the file an edit starts from. Everything here happens before the AI is asked. */
async function readForEdit(ctx: CommandContext, file: string, registry: Registry, allowSecrets: boolean) {
  const abs = path.resolve(ctx.cwd, file);
  if (!(await ctx.fs.exists(abs)))
    throw new CliError('NOT_FOUND', msg('gen.edit.missing', { file }), { pointer: file });
  const text = await ctx.fs.readText(abs);
  const checked = await checkV1(text, '.fdl', false);
  const errors = checked.diagnostics.filter((d) => d.severity === 'error');
  if (!checked.flow || errors.length)
    throw new CliError('USAGE_INVALID_VALUE', msg('gen.edit.invalid', { file, count: errors.length }), {
      pointer: file,
      hint: msg('gen.edit.invalidHint', { file }),
    });
  const secrets = allowSecrets ? [] : likelySecrets(checked.flow, text, registry);
  if (secrets.length)
    throw new CliError('USAGE_INVALID_VALUE', msg('gen.edit.secrets', { places: secrets.join(', ') }), {
      pointer: file,
      hint: msg('gen.edit.secretsHint'),
    });
  return { text, flow: checked.flow, meta: parseFlowFdl(text).meta };
}

/** Where --keep-invalid saves: `<name>.invalid.fdl`, or the first free `<name>.invalid-2.fdl` and on, unless --force. */
async function keptName(ctx: CommandContext, file: string, force: boolean): Promise<string> {
  const base = file.replace(/\.fdl$/i, '');
  for (let n = 1; ; n++) {
    const name = `${base}.invalid${n === 1 ? '' : `-${n}`}.fdl`;
    if (force || !(await ctx.fs.exists(path.resolve(ctx.cwd, name)))) return name;
  }
}

async function readRequest(ctx: CommandContext, prompt: string): Promise<string> {
  if (prompt !== '-') return prompt.trim();
  if (!ctx.stdio) throw new CliError('USAGE_INVALID_VALUE', msg('gen.noStdin'), { pointer: '--prompt' });
  const lines: string[] = [];
  for await (const line of ctx.stdio.lines) lines.push(line);
  return lines.join('\n').trim();
}

export default defineCommand({
  path: ['gen'],
  summary: 'Write or change a flow from a description, using your own AI',
  description:
    'Asks a model for a flow, checks it as `check` does, sends any errors back up to twice, and saves the file only when it is valid. With --edit it changes an existing flow instead, and shows the difference for approval before saving. With --verify it also runs the flow on an example, with no network, files, credentials or models and for at most 10 seconds, and asks for one more fix when the result is wrong. The example is yours (--input and --expect) or, without --expect, one the model writes. The request, the list of standard nodes, your example, what the flow gave for it and, with --edit, that one file go to the AI; no other file does. It uses the program in INFY_LLM_COMMAND when set (the prompt goes to its standard input, and its output is the reply), else INFY_LLM_BASE_URL and INFY_LLM_MODEL (with INFY_LLM_KEY) when set, else your signed-in account when it has the ai:use scope, else the one provider key that is set: ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY or OPENROUTER_API_KEY. With several keys, INFY_LLM_PROVIDER names the one to use. A valid flow can still do the wrong thing, so read it before you run it. Exits 3 when the flow still has errors or --verify still gives the wrong result.',
  keywords: [
    'generate',
    'ai',
    'llm',
    'prompt',
    'describe',
    'model',
    'write',
    'edit',
    'change',
    'english',
    'natural',
    'language',
  ],
  examples: [
    {
      cmd: 'initfinity gen flows/multiply.fdl --prompt "multiply two numbers"',
      why: 'Describe a flow and save it as FDL',
    },
    {
      cmd: 'initfinity gen flows/hello.fdl --edit --yes --prompt "compare 10 with 20 instead"',
      why: 'Change an existing flow; without --yes it asks first',
    },
    {
      cmd: `initfinity gen flows/product.fdl --prompt "multiply a and b" --input '{"a":6,"b":7}' --expect '{"product":42}'`,
      why: 'Save the flow only if it gives the result you expect',
    },
  ],
  input: z.object({
    file: z.string().meta({ positional: true, description: 'File to write, or to change with --edit (.fdl)' }),
    prompt: z.string().meta({ alias: 'p', description: 'What the flow should do, or - to read it from stdin' }),
    model: z
      .string()
      .optional()
      .meta({ alias: 'm', description: 'Model to ask for (default: the one your AI setup names)' }),
    edit: z
      .boolean()
      .default(false)
      .meta({ alias: 'e', description: 'Change the existing file instead of writing a new one' }),
    yes: z.boolean().default(false).meta({ alias: 'y', description: 'Save an --edit without asking' }),
    allowSecrets: z
      .boolean()
      .default(false)
      .meta({ description: 'Let --edit send a file that seems to hold a secret to the AI' }),
    verify: z
      .boolean()
      .default(false)
      .meta({ description: 'Run the flow on an example before saving it, with no permissions' }),
    input: z.string().optional().meta({ description: 'Example inputs for --expect: a JSON object, or @file' }),
    expect: z.string().optional().meta({
      description: 'Outputs the flow should give for --input: a JSON object, or @file (turns on --verify)',
    }),
    force: z.boolean().default(false).meta({ description: 'Overwrite an existing file' }),
    keepInvalid: z.boolean().default(false).meta({
      description: 'When the flow still has errors or the wrong result, keep it beside the file as <name>.invalid.fdl',
    }),
  }),
  output,
  errors: [
    'USAGE_INVALID_VALUE',
    'CONFLICT',
    'NOT_FOUND',
    'CONFIRMATION_REQUIRED',
    'AUTH_REQUIRED',
    'RATE_LIMITED',
    'NETWORK',
    'AI_REPLY',
  ],
  scopes: [],
  untrusted: ['nodes', 'edit', 'verification', 'hosts', 'credentials', 'diagnostics[].message'],
  effect: 'write',
  idempotent: false,
  exitCode: (d) => (d.status === 'invalid' || d.status === 'mismatched' ? 3 : 0),
  async handler(input, ctx) {
    const abs = path.resolve(ctx.cwd, input.file);
    if (path.extname(abs).toLowerCase() !== '.fdl')
      throw new CliError('USAGE_INVALID_VALUE', msg('gen.notFdl', { file: input.file }), {
        pointer: input.file,
        hint: msg('gen.notFdlHint'),
      });
    if (input.edit && input.force)
      throw new CliError('USAGE_INVALID_VALUE', msg('gen.edit.force'), { pointer: '--force' });
    if (input.edit && !input.yes && (!ctx.interactive || input.prompt === '-'))
      throw new CliError('CONFIRMATION_REQUIRED', msg('gen.edit.needsYes'), { hint: msg('gen.edit.needsYesHint') });
    const refuseExisting = async () => {
      if (!input.edit && !input.force && (await ctx.fs.exists(abs)))
        throw new CliError('CONFLICT', `${input.file} already exists`, {
          pointer: input.file,
          hint: 'Pick another name or pass --force to overwrite.',
        });
    };
    // Before the model is asked, so a clash costs nothing.
    await refuseExisting();
    const mine = await readExample(ctx, input.input, input.expect);
    const request = await readRequest(ctx, input.prompt);
    if (!request) throw new CliError('USAGE_INVALID_VALUE', msg('gen.noPrompt'), { pointer: '--prompt' });

    const [hn, std] = await Promise.all([import('@initfinity/host-node'), import('@initfinity/nodes-std')]);
    const registry = std.stdRegistry();
    const before = input.edit ? await readForEdit(ctx, input.file, registry, input.allowSecrets) : undefined;
    const ai = await chooseAi(ctx, hn, input.model ? { model: input.model } : {});
    ctx.log(describeAi(ai));
    const verify = input.verify || mine !== undefined;
    const made = await generateFlow({
      ai,
      system: genSystemPrompt(registry),
      request: `${before ? editRequest(flowForModel(before.flow, before.meta), request) : request}${verify ? verifyRequest(mine) : ''}`,
      ...(verify
        ? { verify: { ...(mine ? { user: mine } : {}), run: (flow, example) => verifyFlow(ctx, flow, example) } }
        : {}),
      log: ctx.log,
      ...(ctx.signal ? { signal: ctx.signal } : {}),
    });

    const model = made.model ?? (ai.model || undefined);
    let verification: z.infer<typeof output>['verification'];
    if (made.verification) {
      const { ports: _ports, ...shown } = made.verification;
      verification = shown;
    }
    const report = {
      path: input.file,
      ai: { via: ai.via, ...(model ? { model } : {}) },
      repairs: made.repairs,
      ...(verification ? { verification } : {}),
      ...(made.usage ? { usage: made.usage } : {}),
      diagnostics: made.diagnostics.map(({ severity, code, message, line, column, nodeId }) => ({
        severity,
        code,
        message,
        line,
        column,
        ...(nodeId ? { nodeId } : {}),
      })),
    };
    const missed = verification?.result === 'mismatched';
    if (!made.flow || missed) {
      const kept = input.keepInvalid ? await keptName(ctx, input.file, input.force) : undefined;
      if (kept) await ctx.fs.writeFile(path.resolve(ctx.cwd, kept), made.fdl);
      return {
        ...report,
        status: missed ? ('mismatched' as const) : ('invalid' as const),
        ...(kept ? { kept } : {}),
        nodes: [],
        needs: [],
        hosts: [],
        credentials: [],
      };
    }
    // The model is not asked to declare hosts: a node that reaches the network fails without one, and it is known from the address.
    const { flow, unknown } = declareHosts(
      before ? keepIdentity(before.flow, made.flow) : made.flow,
      registry,
      std.FIXED_HOSTS,
      before?.flow,
    );
    for (const n of unknown)
      report.diagnostics.push({
        severity: 'warning',
        code: HOST_NOT_DECLARED,
        message: msg('gen.noHost', { node: n }),
        line: 1,
        column: 1,
        nodeId: n,
      });
    const text = writeFlowFdl(flow, { canonical: true, meta: parseFlowFdl(made.fdl).meta }).text;
    const plan = await planFlowV1(flow, registry);
    const result = {
      ...report,
      nodes: flow.nodes.map((n) => ({ id: n.id, type: n.type })),
      needs: plan.declaration?.needs ?? [],
      hosts: plan.declaration?.hosts ?? [],
      credentials: plan.credentials,
    };
    if (!before) {
      // Again, because the model can take minutes and the file may have appeared since.
      await refuseExisting();
      await ctx.fs.writeFile(abs, text);
      return { ...result, status: 'written' as const };
    }

    const diff = diffFlows(before.flow, flow);
    const edit: Edit = {
      diff: renderDiff(diff, 'text'),
      newAccess: newAccess(await planFlowV1(before.flow, registry), plan),
      lostComments: lostComments(before.text, text),
      approved: false,
    };
    // A changed comment alone is still a change, so the texts decide, both in canonical form.
    const same = text === writeFlowFdl(before.flow, { canonical: true, meta: before.meta }).text;
    if (same) return { ...result, edit, status: 'unchanged' as const };
    // The question carries the difference, so --quiet cannot hide what is being approved.
    if (
      !input.yes &&
      !(await ctx.confirm(
        `${[showEdit(edit), ...showVerification(verification)].join('\n')}\n\n${msg('gen.edit.ask', { file: input.file })}`,
      ))
    )
      return { ...result, edit, status: 'declined' as const };
    if (!(await ctx.fs.exists(abs)) || (await ctx.fs.readText(abs)) !== before.text)
      throw new CliError('CONFLICT', msg('gen.edit.changed', { file: input.file }), {
        pointer: input.file,
        hint: msg('gen.edit.changedHint'),
      });
    await ctx.fs.writeFile(abs, text);
    return { ...result, edit: { ...edit, approved: !input.yes }, status: 'written' as const };
  },
  render: (d) => {
    const problems = d.diagnostics.map((x) => `  ${x.line}:${x.column} ${x.severity} ${plain(x.message)} (${x.code})`);
    if (d.status === 'invalid')
      return [
        msg('gen.stillBroken', { rounds: d.repairs }),
        ...problems,
        d.kept ? msg('gen.kept', { file: d.kept }) : msg('gen.nothingWritten'),
      ].join('\n');
    if (d.status === 'mismatched')
      return [
        ...showVerification(d.verification),
        d.kept ? msg('gen.kept', { file: d.kept }) : msg('gen.nothingWritten'),
      ].join('\n');
    const list = (label: string, items: string[]) => (items.length ? [`${label}: ${plain(items.join(', '))}`] : []);
    if (d.status === 'unchanged') return msg('gen.edit.none', { file: d.path });
    if (d.status === 'declined') return msg('gen.edit.declined', { file: d.path });
    if (d.edit)
      return [
        `Changed ${d.path}`,
        // Someone who was asked has just read it.
        ...(d.edit.approved ? [] : [showEdit(d.edit), ...showVerification(d.verification)]),
        ...problems,
        msg('gen.next', { file: d.path }),
      ].join('\n');
    return [
      `Wrote ${d.path} (${d.nodes.length} ${d.nodes.length === 1 ? 'node' : 'nodes'})`,
      ...d.nodes.map((n) => `  ${plain(n.id)}  ${plain(n.type)}`),
      ...list('Needs', d.needs),
      ...list('Hosts', d.hosts),
      ...list('Credentials', d.credentials),
      ...problems,
      ...showVerification(d.verification),
      msg('gen.next', { file: d.path }),
    ].join('\n');
  },
});
