// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { z } from 'zod/v4';
import { defineCommand } from '../define.js';
import { CliError } from '../errors.js';
import { createToolRunner, findTools, noTools } from '../flow-tools.js';
import { createFlowMcpHandler } from '../mcp-flows.js';
import { grantFlags, toolPaths } from '../tool-flags.js';

export default defineCommand({
  path: ['mcp', 'serve'],
  summary: 'Serve your flows to an AI agent as MCP tools over stdio',
  description:
    'Offers every flow that has tool: true as one MCP tool, with the inputs and outputs it declares. A flow is left out, with the reason on stderr, when it needs a permission you did not give with --allow-net, --allow-fs, --allow-mcp, or --allow-llm. Flows are read once at the start, so restart the server after an edit. A run that waits for a person returns its prompt, and the resume tool continues it. Runs are stored under .infy/runs. Add it to your agent with, for example: claude mcp add my-flows -- initfinity mcp serve flows',
  keywords: ['tool', 'expose', 'publish', 'agent', 'assistant', 'model', 'flows'],
  examples: [],
  input: z.object({ paths: toolPaths, ...grantFlags }),
  output: z.object({ messages: z.number() }),
  errors: ['INTERNAL', 'NOT_FOUND', 'USAGE_INVALID_VALUE'],
  scopes: [],
  effect: 'write',
  idempotent: false,
  silent: true,
  handler: async (input, ctx) => {
    if (!ctx.stdio) throw new CliError('INTERNAL', 'mcp serve needs stdio');
    const { write, lines } = ctx.stdio;
    const found = await findTools(ctx, input.paths);
    const { runner, skipped } = await createToolRunner(ctx, found.tools, input);
    const left = [...found.skipped, ...skipped];
    if (runner.tools.length === 0) throw noTools(left);
    for (const s of left) ctx.log(`warning: left out ${s.file}: ${s.reason}`);
    for (const t of runner.tools)
      ctx.log(
        `serving ${t.tool.name} (${t.file})${t.needs.length ? `, may use ${[...t.needs, ...t.hosts].join(', ')}` : ''}`,
      );

    const handle = createFlowMcpHandler(runner);
    const pending = new Set<Promise<void>>();
    let messages = 0;
    try {
      for await (const line of lines) {
        if (!line.trim()) continue;
        messages++;
        let req: unknown;
        try {
          req = JSON.parse(line);
        } catch {
          write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
          continue;
        }
        if (typeof (req as { method?: unknown } | null)?.method !== 'string') continue;
        // Not awaited: a long run must not hold up a ping, a cancel, or another call.
        const answered = handle(req as never).then((res) => {
          if (res) write(JSON.stringify(res));
          pending.delete(answered);
        });
        pending.add(answered);
      }
      await Promise.all(pending);
    } finally {
      runner.dispose();
    }
    return { messages };
  },
});
