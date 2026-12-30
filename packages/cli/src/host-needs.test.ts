// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { stdNodes } from '@initfinity/nodes-std';
import { describe, expect, it } from 'vitest';
import { checkV1 } from './check-v1.js';
import { createRegistry } from './commands/index.js';
import { exampleLine } from './commands/nodes.js';
import { HOST_NOT_DECLARED } from './host-needs.js';
import { testContext } from './testing.js';

const found = async (line: string) =>
  (await checkV1(`#fdl 1\nflow "T"\n${line}\n`, '.fdl', false)).diagnostics.filter((d) => d.code === HOST_NOT_DECLARED);

describe('host-not-declared', () => {
  it('names the line to add, at the node', async () => {
    const [d, ...rest] = await found('h(std.http) url="https://api.example.com/v1"');
    expect(rest).toEqual([]);
    expect(d).toMatchObject({ severity: 'warning', nodeId: 'h', line: 3, column: 1 });
    expect(d?.message).toContain('$needs=`{"net":["api.example.com"]}`');
  });

  it.each([
    ['declared', 'h(std.http) url="https://api.example.com/v1" $needs=`{"net":["api.example.com"]}`'],
    ['declared with a wildcard', 'h(std.http) url="https://api.example.com/v1" $needs=`{"net":["*.example.com"]}`'],
    ['a secret address with some host declared', 'h(std.http) urlSecret=hook $needs=`{"net":["hooks.example.com"]}`'],
    ['no network', 'h(std.const) value=1'],
    ['the platform model', 'h(std.llm) userPrompt=hi'],
  ])('is silent: %s', async (_, line) => {
    expect(await found(line)).toEqual([]);
  });

  it('keeps the hosts already declared, and covers nodes with a fixed host', async () => {
    const [d] = await found('h(std.http) url="https://b.test/" $needs=`{"net":["a.test"]}`');
    expect(d?.message).toContain('{"net":["a.test","b.test"]}');
    expect((await found('c(std.currency.rates)'))[0]?.message).toContain('api.frankfurter.dev');
    expect((await found('h(std.http) urlSecret=hook'))[0]?.message).toContain('<host>');
  });
});

describe('node examples', () => {
  it('declare the host they call', async () => {
    const reg = createRegistry();
    const net = stdNodes.filter((n) => n.needs?.includes('net') && n.type !== 'llm').map((n) => `std.${n.type}`);
    expect(net.length).toBeGreaterThan(4);
    const ctx = testContext();
    const base = await ctx.loadCatalog();
    ctx.loadCatalog = async () => ({
      ...base,
      nodes: net.map((typeKey) => ({ ...base.nodes[0]!, typeKey, fields: [] })),
    });
    for (const type of net) {
      const r = await reg.run(['nodes', 'describe', type], ctx);
      const line = (r.envelope as any).data.fdl as string;
      expect(line, type).toContain('$needs=`{"net":["');
      expect(await found(line), line).toEqual([]);
    }
    expect(exampleLine({ ...base.nodes[0]!, typeKey: 'std.const' })).not.toContain('$needs');
  });
});

describe('a command that is only half typed', () => {
  const hint = async (...argv: string[]) => ((await createRegistry().run(argv, testContext())).envelope as any).error;
  it('lists what may follow, or suggests the nearest', async () => {
    expect((await hint('nodes')).message).toBe('"nodes" is the start of a command, not a whole one');
    expect((await hint('nodes')).hint).toBe('The commands are: nodes describe, nodes list, nodes search.');
    expect((await hint('nodes', 'serch')).hint).toBe('Did you mean "nodes search"?');
    expect((await hint('flows', 'webhook-token')).hint).toContain('flows webhook-token new');
  });
  it('keeps a space between every command and its summary', () => {
    for (const line of createRegistry()
      .helpTop()
      .split('\n')
      .filter((l) => l.startsWith('  ')))
      expect(line).toMatch(/^ {2}\S+(?: \S+)* {2,}\S/);
  });
});
