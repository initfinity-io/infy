// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { describe, expect, it } from 'vitest';
import { createRegistry } from './index.js';
import { createMcpHandler, MCP_PROFILES, type McpProfile } from './mcp.js';
import { DROPPED_OPTIONS, TOOL_TEXT } from './mcp-text.js';
import { TEMPLATES_V1 } from './templates-v1.js';
import { testContext } from './testing.js';

interface Tool {
  name: string;
  title?: string;
  description: string;
  inputSchema: { properties?: Record<string, { description?: string }> };
  annotations: { readOnlyHint: boolean; openWorldHint: boolean };
}

const reg = createRegistry();
await reg.ready();

/** Every scope any command asks for, so no cloud tool is left out of the lists below. */
const SCOPES = [...new Set(reg.list().flatMap((c) => c.scopes))];

const handler = (tools: McpProfile | readonly McpProfile[]) => {
  const ctx = testContext();
  ctx.registry = reg;
  return createMcpHandler(reg, ctx, {}, { tools, scopes: SCOPES });
};
const list = async (tools: McpProfile | readonly McpProfile[]) =>
  ((await handler(tools)({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))?.result as { tools: Tool[] }).tools;

/** Read tools that would only take up context in the smaller sets. */
const ONLY_IN_ALL = ['docs_llms', 'version'];

describe('mcp tool text', () => {
  it('covers every tool in the read, authoring, and local profiles, and nothing that is not offered', async () => {
    const names = (await list('local')).map((t) => t.name);
    expect(Object.keys(TOOL_TEXT).sort()).toEqual([...names, ...ONLY_IN_ALL].sort());
  });

  it('offers docs_llms and version only with all', async () => {
    for (const profile of ['read', 'authoring', 'local'] as const) {
      const names = (await list(profile)).map((t) => t.name);
      for (const gone of ONLY_IN_ALL) expect(names, profile).not.toContain(gone);
      expect(names, profile).toEqual(expect.arrayContaining(['docs_search', 'docs_get', 'doctor']));
    }
    expect((await list('all')).map((t) => t.name)).toEqual(expect.arrayContaining(ONLY_IN_ALL));
  });

  it('gives each of those tools a title and says when to use it, in a readable length', async () => {
    for (const t of await list('local')) {
      expect(t.title, t.name).toBeTruthy();
      expect(t.title?.toLowerCase(), t.name).not.toBe(t.name);
      expect(t.description, t.name).toMatch(
        /\bUse it\b|\bRead `fdl` before\b|\bLeave out\b|\bname the files you mean\b/,
      );
      expect(t.description.length, t.name).toBeLessThan(800);
    }
  });

  it('names only tools, options, and fields that exist', async () => {
    const tools = await list('local');
    const names = new Set(tools.map((t) => t.name));
    for (const t of tools) {
      const known = new Set([...names, ...Object.keys(t.inputSchema.properties ?? {})]);
      const output = JSON.stringify(reg.toMcpTools().find((x) => x.name === t.name)?.outputSchema);
      // `{"net":...}`, `tool: true`, `std.http` and the like are not single words, so they are not looked up.
      for (const [, word = ''] of t.description.matchAll(/`([a-z_]+(?:\.[a-z]+)?)`/g)) {
        if (['fdl', 'errors', 'net', 'initfinity', 'untrusted', 'std.http', 'initfinity.json'].includes(word)) continue;
        const inOutput = word.split('.').every((w) => output?.includes(`"${w}"`));
        expect(known.has(word) || inOutput, `${t.name} mentions ${word}`).toBe(true);
      }
    }
  });

  it('lists the real templates', () => {
    for (const id of ['blank', ...TEMPLATES_V1.map((t) => t.id)]) expect(TOOL_TEXT.new?.description).toContain(id);
  });

  it('describes every option, ends every sentence, and marks only cloud tools as open world', async () => {
    const all = await list([...MCP_PROFILES]);
    const cloud = new Set((await list(['cloud-read', 'cloud-write', 'cloud-run', 'cloud-publish'])).map((t) => t.name));
    expect(cloud.size).toBeGreaterThan(10);
    for (const t of all) {
      // The old text ran two sentences together: "Parse, validate and lint flow files Fields holding ...".
      expect(t.description, t.name).toMatch(/\.$/);
      expect(t.description, t.name).not.toMatch(/[a-z)] (?:Text (?:taken )?from|Needs the|Requires confirm)/);
      expect(t.description, t.name).not.toContain('..');
      expect(t.annotations.openWorldHint, t.name).toBe(cloud.has(t.name));
      for (const [key, p] of Object.entries(t.inputSchema.properties ?? {}))
        expect(p.description, `${t.name} ${key}`).toBeTruthy();
      expect(t.inputSchema.properties?.['api-url'], t.name).toBeUndefined();
      for (const option of DROPPED_OPTIONS[t.name] ?? [])
        expect(t.inputSchema.properties?.[option], `${t.name} ${option}`).toBeUndefined();
    }
  });

  it('drops only options that exist', () => {
    for (const [name, options] of Object.entries(DROPPED_OPTIONS)) {
      const schema = JSON.stringify(reg.toMcpTools().find((t) => t.name === name)?.inputSchema);
      for (const option of options) expect(schema, name).toContain(`"${option}"`);
    }
  });

  it('offers no offline tool that can only fail for want of a network', async () => {
    const names = (await list('all')).map((t) => t.name);
    for (const gone of ['deploy', 'plugin_publish', 'plugin_status', 'plugin_terms', 'plugin_withdraw'])
      expect(names, gone).not.toContain(gone);
    expect(names).toEqual(expect.arrayContaining(['plugin_new', 'plugin_check', 'plugin_pack']));
  });
});
