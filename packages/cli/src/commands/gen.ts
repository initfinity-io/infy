// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import path from 'node:path';
import { parseFlowFdl, writeFlowFdl } from '@initfinity/fdl';
import { z } from 'zod/v4';
import { chooseAi, describeAi } from '../ai-source.js';
import { type CommandContext, defineCommand } from '../define.js';
import { CliError } from '../errors.js';
import { declareHosts, generateFlow } from '../gen-flow.js';
import { genSystemPrompt } from '../gen-prompt.js';
import { planFlowV1 } from '../plan-v1.js';
import { msg } from '../run-messages.js';

const output = z.object({
  path: z.string(),
  /** False when the flow still had errors, so nothing was saved at `path`. */
  written: z.boolean(),
  /** Where an invalid flow was kept, with --keep-invalid. */
  kept: z.string().optional(),
  ai: z.object({ via: z.string(), model: z.string().optional() }),
  repairs: z.number(),
  usage: z.object({ inputTokens: z.number(), outputTokens: z.number() }).optional(),
  nodes: z.array(z.object({ id: z.string(), type: z.string() })),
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

async function readRequest(ctx: CommandContext, prompt: string): Promise<string> {
  if (prompt !== '-') return prompt.trim();
  if (!ctx.stdio) throw new CliError('USAGE_INVALID_VALUE', msg('gen.noStdin'), { pointer: '--prompt' });
  const lines: string[] = [];
  for await (const line of ctx.stdio.lines) lines.push(line);
  return lines.join('\n').trim();
}

export default defineCommand({
  path: ['gen'],
  summary: 'Write a flow from a description, using your own AI',
  description:
    'Asks a model for a flow, checks it as `check` does, sends any errors back up to twice, and saves the file only when it is valid. The request and the list of standard nodes go to the AI; no other file does. It uses INFY_LLM_BASE_URL and INFY_LLM_MODEL (with INFY_LLM_KEY) when set, else your signed-in account when it has the ai:use scope, else the one provider key that is set: ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY or OPENROUTER_API_KEY. With several keys, INFY_LLM_PROVIDER names the one to use. A valid flow can still do the wrong thing, so read it before you run it. Exits 3 when the flow still has errors.',
  keywords: ['generate', 'ai', 'llm', 'prompt', 'describe', 'model', 'write', 'english', 'natural', 'language'],
  examples: [
    {
      cmd: 'initfinity gen flows/multiply.fdl --prompt "multiply two numbers"',
      why: 'Describe a flow and save it as FDL',
    },
  ],
  input: z.object({
    file: z.string().meta({ positional: true, description: 'File to write (.fdl)' }),
    prompt: z.string().meta({ alias: 'p', description: 'What the flow should do, or - to read it from stdin' }),
    model: z
      .string()
      .optional()
      .meta({ alias: 'm', description: 'Model to ask for (default: the one your AI setup names)' }),
    force: z.boolean().default(false).meta({ description: 'Overwrite an existing file' }),
    keepInvalid: z
      .boolean()
      .default(false)
      .meta({ description: 'When the flow still has errors, keep it beside the file as <name>.invalid.fdl' }),
  }),
  output,
  errors: ['USAGE_INVALID_VALUE', 'CONFLICT', 'AUTH_REQUIRED', 'RATE_LIMITED', 'NETWORK', 'AI_REPLY'],
  scopes: [],
  untrusted: ['nodes', 'hosts', 'credentials', 'diagnostics[].message'],
  effect: 'write',
  idempotent: false,
  exitCode: (d) => (d.written ? 0 : 3),
  async handler(input, ctx) {
    const abs = path.resolve(ctx.cwd, input.file);
    if (path.extname(abs).toLowerCase() !== '.fdl')
      throw new CliError('USAGE_INVALID_VALUE', msg('gen.notFdl', { file: input.file }), {
        pointer: input.file,
        hint: msg('gen.notFdlHint'),
      });
    const refuseExisting = async () => {
      if (!input.force && (await ctx.fs.exists(abs)))
        throw new CliError('CONFLICT', `${input.file} already exists`, {
          pointer: input.file,
          hint: 'Pick another name or pass --force to overwrite.',
        });
    };
    // Before the model is asked, so a clash costs nothing.
    await refuseExisting();
    const request = await readRequest(ctx, input.prompt);
    if (!request) throw new CliError('USAGE_INVALID_VALUE', msg('gen.noPrompt'), { pointer: '--prompt' });

    const [hn, std] = await Promise.all([import('@initfinity/host-node'), import('@initfinity/nodes-std')]);
    const registry = std.stdRegistry();
    const ai = await chooseAi(ctx, hn, input.model ? { model: input.model } : {});
    ctx.log(describeAi(ai));
    const made = await generateFlow({
      ai,
      system: genSystemPrompt(registry),
      request,
      log: ctx.log,
      ...(ctx.signal ? { signal: ctx.signal } : {}),
    });

    const model = made.model ?? (ai.model || undefined);
    const report = {
      path: input.file,
      ai: { via: ai.via, ...(model ? { model } : {}) },
      repairs: made.repairs,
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
    if (!made.flow) {
      const kept = input.keepInvalid ? input.file.replace(/\.fdl$/i, '.invalid.fdl') : undefined;
      if (kept) await ctx.fs.writeFile(path.resolve(ctx.cwd, kept), made.fdl);
      return { ...report, written: false, ...(kept ? { kept } : {}), nodes: [], needs: [], hosts: [], credentials: [] };
    }
    // The model is not asked to declare hosts: a node that reaches the network fails without one, and it is known from the address.
    const { flow, unknown } = declareHosts(made.flow, registry, std.FIXED_HOSTS);
    for (const n of unknown)
      report.diagnostics.push({
        severity: 'warning',
        code: 'host-not-declared',
        message: msg('gen.noHost', { node: n }),
        line: 1,
        column: 1,
        nodeId: n,
      });
    const text = writeFlowFdl(flow, { canonical: true, meta: parseFlowFdl(made.fdl).meta }).text;
    const plan = await planFlowV1(flow, registry);
    // Again, because the model can take minutes and the file may have appeared since.
    await refuseExisting();
    await ctx.fs.writeFile(abs, text);
    return {
      ...report,
      written: true,
      nodes: flow.nodes.map((n) => ({ id: n.id, type: n.type })),
      needs: plan.declaration?.needs ?? [],
      hosts: plan.declaration?.hosts ?? [],
      credentials: plan.credentials,
    };
  },
  render: (d) => {
    const problems = d.diagnostics.map((x) => `  ${x.line}:${x.column} ${x.severity} ${plain(x.message)} (${x.code})`);
    if (!d.written)
      return [
        msg('gen.stillBroken', { rounds: d.repairs }),
        ...problems,
        d.kept ? msg('gen.kept', { file: d.kept }) : msg('gen.nothingWritten'),
      ].join('\n');
    const list = (label: string, items: string[]) => (items.length ? [`${label}: ${plain(items.join(', '))}`] : []);
    return [
      `Wrote ${d.path} (${d.nodes.length} ${d.nodes.length === 1 ? 'node' : 'nodes'})`,
      ...d.nodes.map((n) => `  ${plain(n.id)}  ${plain(n.type)}`),
      ...list('Needs', d.needs),
      ...list('Hosts', d.hosts),
      ...list('Credentials', d.credentials),
      ...problems,
      msg('gen.next', { file: d.path }),
    ].join('\n');
  },
});
