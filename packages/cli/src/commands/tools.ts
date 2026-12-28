// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import { z } from 'zod/v4';
import type { CommandContext } from '../define.js';
import { defineCommand } from '../define.js';
import { CliError } from '../errors.js';
import { type FlowTool, findTools, noTools } from '../flow-tools.js';
import { grantFlags, toolPaths } from '../tool-flags.js';
import run, { RUN_EXIT, runOutput } from './run.js';

const name = z.string().meta({ positional: true, description: 'Tool name, as tools list shows it' });
const where = z.array(z.string()).default([]).meta({
  description: 'Flow file or folder to look in (repeatable; default: the flows folder of the project)',
});

async function toolNamed(ctx: CommandContext, wanted: string, paths: readonly string[]): Promise<FlowTool> {
  const { tools, skipped } = await findTools(ctx, paths);
  const t = tools.find((x) => x.tool.name === wanted);
  if (t) return t;
  if (tools.length === 0) throw noTools(skipped);
  throw new CliError('NOT_FOUND', `No tool named ${wanted} (tools: ${tools.map((x) => x.tool.name).join(', ')})`, {
    pointer: wanted,
    hint: 'Run `infy tools list` to see each tool, and why a flow was left out.',
  });
}

const summary = z.object({
  name: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  file: z.string(),
  needs: z.array(z.string()),
  hosts: z.array(z.string()),
});

export const toolsList = defineCommand({
  path: ['tools', 'list'],
  summary: 'List the flows that can be used as tools',
  description:
    'Shows every flow that has tool: true, with the permissions it needs, and says why a flow that asks to be a tool cannot be one.',
  keywords: ['callable', 'agent', 'assistant', 'mcp', 'available'],
  examples: [{ cmd: 'initfinity tools list', why: 'See which flows an agent can be given' }],
  input: z.object({ paths: toolPaths }),
  output: z.object({
    tools: z.array(summary),
    skipped: z.array(z.object({ file: z.string(), reason: z.string() })),
  }),
  errors: ['NOT_FOUND'],
  scopes: [],
  effect: 'read',
  idempotent: true,
  untrusted: ['tools[].title', 'tools[].description', 'skipped[].reason'],
  handler: async (input, ctx) => {
    const { tools, skipped } = await findTools(ctx, input.paths);
    return {
      tools: tools.map(({ tool, file, needs, hosts }) => ({
        name: tool.name,
        ...(tool.title ? { title: tool.title } : {}),
        ...(tool.description ? { description: tool.description } : {}),
        file,
        needs,
        hosts,
      })),
      skipped,
    };
  },
  render: (d) =>
    [
      ...(d.tools.length ? [] : ['No tools. A flow becomes one with tool: true and declared inputs or outputs.']),
      ...d.tools.map((t) => {
        const needs = t.needs.length ? `\n  needs ${[...t.needs, ...t.hosts].join(', ')}` : '';
        return `${t.name}  ${t.file}\n  ${t.description ?? ''}${needs}`;
      }),
      ...d.skipped.map((s) => `left out ${s.file}: ${s.reason}`),
    ].join('\n'),
});

export const toolsSchema = defineCommand({
  path: ['tools', 'schema'],
  summary: 'Print the tool definition of a flow',
  description: 'The name, description, and JSON Schemas an agent gets for the flow, the same ones mcp serve sends.',
  keywords: ['definition', 'json', 'parameters', 'function', 'arguments'],
  examples: [],
  input: z.object({ name, in: where }),
  output: z.object({
    name: z.string(),
    title: z.string().optional(),
    description: z.string().optional(),
    inputSchema: z.record(z.string(), z.unknown()),
    outputSchema: z.record(z.string(), z.unknown()),
  }),
  errors: ['NOT_FOUND'],
  scopes: [],
  effect: 'read',
  idempotent: true,
  untrusted: ['title', 'description', 'inputSchema', 'outputSchema'],
  handler: async (input, ctx) => (await toolNamed(ctx, input.name, input.in)).tool,
  render: (d) => JSON.stringify(d, null, 2),
});

// A call that worked repeats its input in `outputs` and `trace`, which an agent would pay for twice.
const callOutput = runOutput.partial({ outputs: true, trace: true });

export const toolsCall = defineCommand({
  path: ['tools', 'call'],
  summary: 'Call a flow as a tool, the way an agent would',
  description:
    'Checks the input against what the flow declares, runs it on this machine, and prints the declared outputs under result. --trace adds the value of every port and the trace, as run prints them; a run that did not succeed always has them. Exit codes match run.',
  keywords: ['invoke', 'try', 'execute'],
  examples: [],
  input: z.object({
    name,
    in: where,
    input: z.string().optional().meta({ description: 'Values for the flow inputs: a JSON object, or @file' }),
    runId: z.string().optional().meta({ description: 'Name of the run in .infy/runs' }),
    trace: z.boolean().default(false).meta({ description: 'Also print the value of every port, and the trace' }),
    ...grantFlags,
  }),
  output: callOutput,
  errors: run.errors,
  scopes: [],
  effect: 'write',
  idempotent: false,
  untrusted: ['outputs', 'result', 'error.message', 'trace', 'diagnostics[].message'],
  exitCode: (d) => RUN_EXIT[d.status],
  handler: async ({ name: wanted, in: paths, trace: full, ...rest }, ctx): Promise<z.infer<typeof callOutput>> => {
    const { file } = await toolNamed(ctx, wanted, paths);
    const done = await run.handler({ ...rest, file: path.resolve(ctx.cwd, file), resume: false } as never, ctx);
    if (full || done.status !== 'succeeded') return done;
    const { outputs: _outputs, trace: _trace, ...short } = done;
    return { ...short, result: done.result ?? {} };
  },
  render: (d, ctx) => run.render?.({ ...d, outputs: d.outputs ?? {}, trace: d.trace ?? [] }, ctx) ?? '',
});
