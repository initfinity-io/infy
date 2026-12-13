// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Json } from '@initfinity/node-api';
import { canonicalJson, type Plan, sha256Hex } from '@initfinity/runtime';

/** A tool an MCP server offers: its name, description, and input and output schemas. */
export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Json;
  outputSchema?: Json;
}
/** The result of an MCP tool call: the content, optional structured content, and whether the tool reported an error. */
export interface McpResult {
  content: Json[];
  structured?: Json;
  isError: boolean;
}
/** The declaration of one MCP server in a plan. */
export type McpServerSpec = NonNullable<Plan['mcpServers']>[string];

/** A connection to one MCP server. Real clients (http, stdio) implement this; tests use a mock. */
export interface McpClient {
  listTools(): Promise<McpTool[]>;
  callTool(name: string, args: Json, signal: AbortSignal): Promise<McpResult>;
  /** Best-effort cancel of the call in flight. */
  cancel?(): Promise<void> | void;
  close?(): Promise<void> | void;
}

/** Options for the `mcp` capability: how to connect to a server, and which tool lists to pin. */
export interface McpOptions {
  /** `auth` carries the placed credential for an http server that declares one; the value is resolved late, inside the recorded effect. */
  connect(
    spec: McpServerSpec,
    server: string,
    auth?: { headers: { [name: string]: string }; url: string },
  ): Promise<McpClient>;
  /** `server -> tool -> schemaHash` from the approval. A listed tool whose hash differs fails with IF5201; absent means unpinned. */
  pins?: { [server: string]: { [tool: string]: string } };
}

/** An MCP failure. `slug` is the stable error identifier. */
export class McpError extends Error {
  constructor(
    public slug: string,
    message: string,
  ) {
    super(message);
  }
}

/** SHA-256 over canonical JSON of name, description, input schema and, when present, output schema. */
export function schemaHash(t: McpTool): string {
  const body = {
    name: t.name,
    description: t.description ?? '',
    inputSchema: t.inputSchema ?? null,
    ...(t.outputSchema === undefined ? {} : { outputSchema: t.outputSchema }),
  };
  return `sha256:${sha256Hex(new TextEncoder().encode(canonicalJson(body)))}`;
}

/** Lists each declared server's tools and returns the pins to store with the approval (`infy approve`). */
export async function pinTools(
  plan: Plan,
  connect: McpOptions['connect'],
): Promise<{ [server: string]: { [tool: string]: string } }> {
  // No prototype, so a server or tool named `__proto__` is an ordinary key.
  const pins: { [server: string]: { [tool: string]: string } } = Object.create(null);
  for (const d of plan.declaration.mcp) {
    const spec = plan.mcpServers?.[d.server];
    if (!spec) throw new McpError('mcp-server-not-found', `The plan declares no server ${d.server}.`);
    const client = await connect(spec, d.server);
    try {
      const listed = await client.listTools();
      const serverPins: { [tool: string]: string } = Object.create(null);
      pins[d.server] = serverPins;
      for (const { name } of d.tools) {
        const t = listed.find((x) => x.name === name);
        if (!t) throw new McpError('mcp-tool-not-found', `The server ${d.server} has no tool ${name}.`);
        serverPins[name] = schemaHash(t);
      }
    } finally {
      await client.close?.();
    }
  }
  return pins;
}

/** The declaration with each tool's schema hash filled in. */
export function pinnedDeclaration(
  plan: Plan,
  pins: { [server: string]: { [tool: string]: string } },
): Plan['declaration']['mcp'] {
  return plan.declaration.mcp.map((d) => ({
    ...d,
    tools: d.tools.map((t) => {
      const schemaHash = pins[d.server]?.[t.name];
      return { ...t, ...(schemaHash ? { schemaHash } : {}) };
    }),
  }));
}
