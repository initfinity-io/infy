// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { describe, expect, it } from 'vitest';
import { createRegistry } from './commands/index.js';
import type { LocalGrants } from './local-host.js';
import { createMcpHandler, type McpProfile } from './mcp.js';
import { HELLO_FDL, testContext } from './testing.js';

const reg = createRegistry();
const NONE: LocalGrants = { allowNet: [], allowFs: [], allowMcp: [], allowLlm: false };
const FETCH = '#fdl 1\nflow "F"\nh(std.http) url="https://api.example.test/x"\n';

const server = (files: Record<string, string>, grants?: LocalGrants, tools: McpProfile = 'local') => {
  const logs = new Map<string, unknown[]>();
  const ctx = testContext(files);
  ctx.runStore = {
    append: async (id: string, e: unknown) => void logs.set(id, [...(logs.get(id) ?? []), e]),
    load: async (id: string) => logs.get(id) ?? [],
    list: async () => [...logs.keys()],
  };
  const h = createMcpHandler(reg, ctx, {}, { tools, ...(grants ? { grants } : {}) });
  return async (method: string, params?: Record<string, unknown>) =>
    ((await h({ jsonrpc: '2.0', id: 1, method, params } as never)) as any).result;
};
const run = (args: Record<string, unknown>) => ({ name: 'run', arguments: args });

describe('the local tool profile', () => {
  it('adds only run and test to authoring', async () => {
    const names = async (p: McpProfile) =>
      (await server({}, undefined, p)('tools/list')).tools.map((t: any) => t.name) as string[];
    const authoring = await names('authoring');
    expect((await names('local')).filter((n) => !authoring.includes(n)).sort()).toEqual(['run', 'test']);
    expect(await names('read')).not.toContain('run');
  });

  it('runs a flow and returns its values', async () => {
    const r = await server({ '/work/h.fdl': HELLO_FDL })('tools/call', run({ file: 'h.fdl' }));
    expect(r.isError).toBe(false);
    expect(r.structuredContent).toMatchObject({ status: 'succeeded', outputs: { 'cmp.result': true } });
  });

  it.each(['local', 'all'] as const)('%s: no tool shows or accepts a permission', async (profile) => {
    const call = server({ '/work/f.fdl': FETCH }, NONE, profile);
    for (const t of (await call('tools/list')).tools)
      for (const key of Object.keys(t.inputSchema.properties ?? {})) expect(key, t.name).not.toMatch(/^allow/);
    for (const extra of [
      { allowNet: ['api.example.test'] },
      { allowFs: ['/'] },
      { allowMcp: ['x'] },
      { allowLlm: true },
    ]) {
      const r = await call('tools/call', run({ file: 'f.fdl', ...extra }));
      expect(r.isError).toBe(true);
      expect(r.structuredContent.error).toMatchObject({ code: 'USAGE_UNKNOWN_FLAG', pointer: Object.keys(extra)[0] });
    }
  });

  it('says that the user has to allow a host, and that the flow must declare it', async () => {
    const r = await server({ '/work/f.fdl': FETCH }, NONE)('tools/call', run({ file: 'f.fdl' }));
    expect(r.structuredContent.status).toBe('permission-needed');
    expect(r.structuredContent.next).toContain('Tell the user');
    expect(r.structuredContent.diagnostics.map((d: any) => d.code)).toEqual(['IF1201', 'host-not-declared']);
  });

  it('gives a flow what the server was started with, and marks the tool as reaching out', async () => {
    // The host is allowed but not declared by the flow, so the run starts, and is refused before any connection.
    const call = server(
      { '/work/f.fdl': FETCH.replace('api.example.test/x', '127.0.0.1:9/x') },
      { ...NONE, allowNet: ['127.0.0.1'] },
    );
    const r = await call('tools/call', run({ file: 'f.fdl' }));
    expect(r.structuredContent.status).toBe('failed');
    expect(r.structuredContent.error.message).toContain(
      'Add the host to $needs on node "h", as in $needs=`{"net":["127.0.0.1"]}`.',
    );
    const tool = (await call('tools/list')).tools.find((t: any) => t.name === 'run');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, openWorldHint: true });
  });

  it('stops a run that never ends', async () => {
    const ctx = testContext({ '/work/t.fdl': '#fdl 1\nflow "T"\nt(std.interval) interval=20 count=100000\n' });
    ctx.runLimitMs = 200;
    ctx.runStore = { append: async () => {}, load: async () => [], list: async () => [] };
    const r = await reg.run(['run', 't.fdl'], ctx);
    expect((r.envelope as any).data).toMatchObject({
      status: 'canceled',
      next: expect.stringContaining('0.2 seconds'),
    });
  });
});
