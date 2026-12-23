// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import http from 'node:http';
import { createNodeHost, runFlow } from '@initfinity/host-node';
import { compile, type Permissions } from '@initfinity/runtime';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stdImpls, stdRegistry } from './index.js';

const perms: Permissions = { net: {}, fs: false, env: false, exec: false, code: true, secrets: true, caps: [] };
type Seen = { method?: string; headers: http.IncomingHttpHeaders; body: { [k: string]: unknown } };
const seen: Seen[] = [];
const REPLIES: { [path: string]: [number, string] } = {
  '/ok': [200, '{"data":{"user":{"name":"Ada"}}}'],
  '/partial': [200, '{"data":{"user":null},"errors":[{"message":"No such user","path":["user"]}]}'],
  '/refused': [400, '{"errors":[{"message":"Syntax Error"}]}'],
  '/down': [503, 'busy'],
  '/html': [200, '<html></html>'],
  '/other': [200, '{"ok":true}'],
};
let server: http.Server;
let base = '';
beforeAll(async () => {
  server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => {
      b += c;
    });
    req.on('end', () => {
      seen.push({ method: req.method, headers: req.headers, body: JSON.parse(b) });
      const [status, text] = REPLIES[req.url ?? ''] ?? [404, ''];
      res.statusCode = status;
      res.end(text);
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://localhost:${(server.address() as { port: number }).port}`;
});
afterAll(() => {
  server.close();
});

const go = async (
  path: string,
  config: object = {},
  wired?: unknown,
  extra: object[] = [],
  extraEdges: object[] = [],
) => {
  const nodes = [
    {
      id: 'g',
      type: 'std.graphql',
      config: { url: base + path, query: 'query Q($id: ID) { user(id: $id) { name } }', ...config },
      needs: { net: ['localhost'] },
    },
    ...(wired === undefined ? [] : [{ id: 'v', type: 'std.const', config: { value: wired } }]),
    ...extra,
  ].map((n) => ({ version: 1, config: {}, ...n }));
  const edges = [...(wired === undefined ? [] : [{ from: 'v.out', to: 'g.variables' }]), ...extraEdges];
  const nh = createNodeHost({
    nodes: stdImpls(),
    permissions: perms,
    allowPrivate: true,
    credentials: { resolve: (n: string) => (n === 'api' ? 'T0-SECRET' : undefined) },
  });
  const c = compile({ format: 'initfinity.flow/1', id: 'f', name: 'f', nodes, edges }, stdRegistry(), nh.info);
  expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const r = await (await runFlow(c.plan!, nh)).done;
  nh.dispose();
  return r;
};

describe('std.graphql', () => {
  it('posts the query as JSON and gives back the data', async () => {
    const r = await go('/ok', { operationName: 'Q' });
    expect(r.state.outputs).toMatchObject({ 'g.data': { user: { name: 'Ada' } }, 'g.errors': [] });
    const last = seen.at(-1)!;
    expect(last.method).toBe('POST');
    expect(last.headers['content-type']).toBe('application/json');
    expect(last.headers.accept).toContain('application/graphql-response+json');
    expect(last.body).toEqual({ query: 'query Q($id: ID) { user(id: $id) { name } }', operationName: 'Q' });
  });
  it('lets wired variables win over configured ones', async () => {
    await go('/ok', { variables: { id: 1, lang: 'en' } }, { id: 2 });
    expect(seen.at(-1)!.body.variables).toEqual({ id: 2, lang: 'en' });
  });
  it('sends the credential and custom headers, and keeps the credential out of the log', async () => {
    const r = await go('/ok', { auth: 'api', headers: { accept: 'application/json', 'X-Team': 'a' } });
    const { headers } = seen.at(-1)!;
    expect(headers.authorization).toContain('T0-SECRET');
    expect(headers).toMatchObject({ accept: 'application/json', 'x-team': 'a' });
    expect(JSON.stringify(r.events)).not.toContain('T0-SECRET');
  });
  it('fails on an errors list even with status 200, unless asked to output it', async () => {
    const bad = await go('/partial');
    expect(bad.status).toBe('failed');
    expect(bad.error).toMatchObject({ slug: 'graphql-error', message: 'No such user' });
    const ok = await go('/partial', { onErrors: 'output' });
    expect(ok.state.outputs).toMatchObject({
      'g.data': { user: null },
      'g.errors': [{ message: 'No such user', path: ['user'] }],
    });
  });
  it('gives an error edge the server errors', async () => {
    const r = await go(
      '/partial',
      {},
      undefined,
      [{ id: 'm', type: 'std.merge' }],
      [{ from: 'g.error', to: 'm.items', kind: 'error' }],
    );
    expect(r.state.outputs['m.out']).toMatchObject([
      { code: 'graphql-error', data: { errors: [{ message: 'No such user' }] } },
    ]);
  });
  it('fails on a bad status, with the reason when the server gives one', async () => {
    expect((await go('/refused', { onErrors: 'output' })).error).toMatchObject({ message: 'HTTP 400: Syntax Error' });
    expect((await go('/down')).error).toMatchObject({ message: 'HTTP 503' });
  });
  it('refuses an answer that is not GraphQL, and bad settings before any call', async () => {
    expect((await go('/html')).error).toMatchObject({ slug: 'bad-response' });
    expect((await go('/other')).error).toMatchObject({ slug: 'bad-response' });
    const calls = seen.length;
    expect((await go('/ok', { query: ' ' })).error).toMatchObject({ slug: 'bad-query' });
    expect((await go('/ok', {}, [1])).error).toMatchObject({ slug: 'bad-variables' });
    expect(seen).toHaveLength(calls);
  });
});
