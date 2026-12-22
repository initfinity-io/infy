// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { type Credential, defineNode, field, type Json, NodeError, port } from '@initfinity/node-api';

type Obj = { [k: string]: Json };
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Most errors a failure carries: enough to act on, small enough to stay under the failure data limit. */
const MAX_ERRORS = 10;

const messageOf = (e: Json | undefined): string =>
  (isObj(e) && typeof e.message === 'string' ? e.message : 'The server gave no message.').slice(0, 300);

function variablesOf(configured: unknown, wired: unknown): Obj | undefined {
  for (const v of [configured, wired])
    if (v !== undefined && v !== null && !isObj(v))
      throw new NodeError('bad-variables', 'Variables must be an object of names and values.');
  const all = { ...(configured as Obj | null | undefined), ...(wired as Obj | null | undefined) };
  return Object.keys(all).length > 0 ? all : undefined;
}

/**
 * One GraphQL request over HTTP POST. A server reports a failed query with status 200 and an `errors` list, which
 * `std.http` would pass on as a success; this node fails on it unless `onErrors` is `output`.
 */
export const graphql = defineNode({
  type: 'graphql',
  version: 1,
  needs: ['net'],
  cacheable: { effects: 'fetch' },
  inputs: { variables: port.any({ optional: true }) },
  outputs: { data: port.any(), errors: port.array(port.any()) },
  config: {
    url: field.string(),
    query: field.string(),
    variables: field.json({ optional: true }),
    operationName: field.string({ optional: true }),
    headers: field.json({ optional: true }),
    auth: field.credential({ optional: true }),
    onErrors: field.select(['fail', 'output'], 'fail'),
  },
  run: async ({ variables: wired }, ctx) => {
    if (!ctx.fetch) throw new NodeError('permission-denied', 'Network access is not granted.');
    const url = String(ctx.config.url ?? '');
    const query = String(ctx.config.query ?? '');
    if (!url) throw new NodeError('bad-url', 'The node needs a url.');
    if (!query.trim()) throw new NodeError('bad-query', 'The node needs a query.');
    const variables = variablesOf(ctx.config.variables, wired);
    const operationName = String(ctx.config.operationName ?? '');
    const headers = { ...(ctx.config.headers as Record<string, string> | null | undefined) };
    if (!Object.keys(headers).some((h) => h.toLowerCase() === 'accept'))
      headers.Accept = 'application/graphql-response+json, application/json;q=0.9';
    const auth = ctx.config.auth as string | Credential | undefined;
    const res = await ctx.fetch(url, {
      method: 'POST',
      headers,
      auth: typeof auth === 'string' ? (auth ? { $credential: auth } : undefined) : auth || undefined,
      body: { query, ...(variables ? { variables } : {}), ...(operationName ? { operationName } : {}) },
    });
    let reply: Json = null;
    try {
      reply = JSON.parse(await res.text()) as Json;
    } catch {
      /* not JSON: reported below */
    }
    const errors = isObj(reply) && Array.isArray(reply.errors) ? reply.errors : [];
    // A bad status is a failure whatever `onErrors` says: the request itself was refused, so there is no partial data.
    if (!res.ok)
      throw new NodeError('http-error', `HTTP ${res.status}${errors.length > 0 ? `: ${messageOf(errors[0])}` : ''}`, {
        retryable: res.status >= 500,
        data: { status: res.status, errors: errors.slice(0, MAX_ERRORS) },
      });
    if (!isObj(reply) || (!('data' in reply) && errors.length === 0))
      throw new NodeError('bad-response', 'The server did not answer with a GraphQL response.');
    const data = reply.data ?? null;
    if (errors.length > 0 && ctx.config.onErrors !== 'output')
      throw new NodeError('graphql-error', messageOf(errors[0]), { data: { errors: errors.slice(0, MAX_ERRORS) } });
    return { data, errors };
  },
});
