// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { CLI_VERSION } from './commands/version.js';

export const MCP_PROTOCOL = '2025-11-25';
const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
/**
 * The stateless revision: no `initialize`, every request names its version in `_meta`, and results carry
 * `resultType`. These servers answer both eras, told apart per request by that `_meta` key.
 */
export const MCP_PROTOCOL_STATELESS = '2026-07-28';
const META_VERSION = 'io.modelcontextprotocol/protocolVersion';
const META_SERVER_INFO = 'io.modelcontextprotocol/serverInfo';
const UNSUPPORTED_PROTOCOL_VERSION = -32022;
/** How long a client may reuse a list result. The lists only change when the program restarts. */
const LIST_TTL_MS = 300_000;

export type Json = Record<string, unknown>;
export interface RpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Json;
}

/** How a method answers: with a result, or with a protocol error. */
export interface RpcAnswer {
  id: string | number | null;
  reply(result: unknown): Json;
  fail(code: number, message: string, data?: unknown): Json;
}

/**
 * The part of an MCP server that is the same for every server: versions, both protocol eras, `initialize`,
 * `server/discover`, and `ping`. `route` answers the rest, and returns undefined for a method it does not have.
 * The returned function takes one JSON-RPC message, and returns undefined for a notification.
 */
export function createRpc(
  server: { name: string; instructions: string; capabilities: Json; cacheScope: 'public' | 'private' },
  route: (method: string, params: Json, answer: RpcAnswer) => Promise<Json | undefined>,
): (req: RpcRequest) => Promise<Json | undefined> {
  const info = { name: server.name, version: CLI_VERSION };
  return async (req) => {
    if (req.id === undefined) return undefined; // notification
    const id = req.id;
    const asked = (req.params?._meta as Json | undefined)?.[META_VERSION];
    const stateless = typeof asked === 'string';
    const listed = req.method.endsWith('/list') || req.method === 'server/discover';
    /** In the stateless era every result says it is complete, names the server, and lists say how long they stay valid. */
    const reply = (result: unknown): Json => ({
      jsonrpc: '2.0',
      id,
      result:
        stateless && result && typeof result === 'object'
          ? {
              ...(result as Json),
              resultType: 'complete',
              ...(listed ? { ttlMs: LIST_TTL_MS, cacheScope: server.cacheScope } : {}),
              _meta: { ...((result as Json)._meta as Json | undefined), [META_SERVER_INFO]: info },
            }
          : result,
    });
    const fail = (code: number, message: string, data?: unknown): Json => ({
      jsonrpc: '2.0',
      id,
      error: { code, message, ...(data !== undefined ? { data } : {}) },
    });
    if (stateless && asked !== MCP_PROTOCOL_STATELESS) {
      return fail(UNSUPPORTED_PROTOCOL_VERSION, 'Unsupported protocol version', {
        supported: [MCP_PROTOCOL_STATELESS, ...SUPPORTED],
        requested: asked,
      });
    }
    const { capabilities, instructions } = server;
    switch (req.method) {
      case 'initialize': {
        const wanted = String(req.params?.protocolVersion ?? '');
        return reply({
          protocolVersion: SUPPORTED.includes(wanted) ? wanted : MCP_PROTOCOL,
          capabilities,
          serverInfo: info,
          instructions,
        });
      }
      case 'server/discover':
        return reply({ supportedVersions: [MCP_PROTOCOL_STATELESS, ...SUPPORTED], capabilities, instructions });
      case 'ping':
        return reply({});
      default:
        return (
          (await route(req.method, req.params ?? {}, { id, reply, fail })) ??
          fail(-32601, `Method not found: ${req.method}`)
        );
    }
  };
}
