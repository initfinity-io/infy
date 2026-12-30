// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Credential, Ctx, FetchInit, FetchResponse, Json, NodeDefinition } from '@initfinity/node-api';
import { NodeError } from '@initfinity/node-api';
import {
  assertCredentialHost,
  CapError,
  createAccess,
  createEgress,
  type Host,
  type Invocation,
  type Outcome,
  type Plan,
  type RunHandle,
  type RunOptions,
  resolveCredential,
  sha256Hex,
  startRun,
} from '@initfinity/runtime';
import { bytesToHex, hexToBytes } from './bytes.js';
import { systemClock } from './clock.js';
import { encodeBody, FETCH_INLINE_BYTES, place } from './core-request.js';
import type { HostCoreOptions, NodeHost } from './core-types.js';
import type { LlmRequest, LlmResult } from './llm.js';
import { McpError, type McpResult, schemaHash } from './mcp.js';
import { type QuickJsOptions, runQuickJs } from './quickjs.js';
import { pollJob, RemoteError, type RemoteRequest } from './remote.js';
import type { RunStore } from './store.js';
import { type TableCapability, tableOperations } from './table.js';

export type { HostCoreOptions, NodeHost, NodeImpl } from './core-types.js';

class Suspend extends Error {
  constructor(
    public kind: string,
    public data?: Json,
    public timeout?: { ms: number; outputs?: { [p: string]: Json } },
  ) {
    super('suspended');
  }
}

/** Some services, such as the GitHub API, refuse a request that does not say what sent it. A flow can set its own. */
const USER_AGENT = 'Initfinity (+https://initfinity.io)';

/** The transport with a `user-agent` on every request that has none, also after a redirect to another host. */
function named(t: HostCoreOptions['transport']): HostCoreOptions['transport'] {
  return {
    resolve: (host) => t.resolve(host),
    connect: (url, address, headers, req) =>
      t.connect(
        url,
        address,
        Object.keys(headers ?? {}).some((k) => k.toLowerCase() === 'user-agent')
          ? headers
          : { ...headers, 'user-agent': USER_AGENT },
        req,
      ),
  };
}

/** Builds the Host the driver runs against, and the HostInfo the compiler checks plans with. */
export function createHost(o: HostCoreOptions): NodeHost {
  const hostFs = o.fs;
  const access = createAccess(o.permissions);
  const transport = named(o.transport);
  const impls = o.nodes;
  const executors = [...new Set(Object.values(impls).map((i) => i.executor))];

  /** The `mcp` capability for one activation: approval, pin check and the call are one recorded effect of kind `mcp`. */
  function mcpFor(
    inv: Invocation,
    plan: Plan | undefined,
  ): { call(server: string, tool: string, args: Json): Promise<McpResult> } {
    return {
      async call(server, tool, args) {
        if (!o.mcp) throw new CapError('permission-denied', 'No MCP client is configured on this host.');
        if (!(o.permissions.mcp ?? []).includes(server))
          throw new CapError('mcp-not-approved', `The MCP server ${server} is not approved to run.`);
        const spec = plan?.mcpServers?.[server];
        if (!spec) throw new CapError('permission-denied', `The flow does not declare the MCP server ${server}.`);
        if (spec.transport === 'stdio') access.exec();
        if (spec.transport === 'http') {
          const host = new URL(spec.url).hostname;
          const allow = o.permissions.net === false ? [] : o.permissions.net.allow;
          if (allow !== undefined && !allow.some((p) => (p.startsWith('*.') ? host.endsWith(p.slice(1)) : p === host)))
            throw new CapError('permission-denied', `The flow does not declare network access to ${host}.`);
        }
        const mcp = o.mcp;
        return inv.effects.call('mcp', async () => {
          let auth: { headers: { [name: string]: string }; url: string } | undefined;
          if (spec.transport === 'http' && spec.credential) {
            const value = await resolveCredential(o.credentials, spec.credential);
            await assertCredentialHost(o.credentials, spec.credential, new URL(spec.url).hostname);
            auth = place(undefined, value, spec.url);
          }
          const client = await mcp.connect(spec, server, auth);
          inv.onCancel('mcp', () => client.cancel?.());
          try {
            const listed = await client.listTools();
            const found = listed.find((t) => t.name === tool);
            if (!found) throw new McpError('mcp-tool-not-found', `The server ${server} has no tool ${tool}.`);
            const pin = mcp.pins?.[server]?.[tool];
            if (pin !== undefined && pin !== schemaHash(found))
              throw new McpError(
                'mcp-schema-drift',
                `The tool ${tool} on ${server} changed since it was approved. Run infy approve to pin it again.`,
              );
            return (await client.callTool(tool, args, inv.signal)) as never;
          } finally {
            await client.close?.();
          }
        }) as Promise<McpResult>;
      },
    };
  }

  /** The `llm` capability: one recorded effect per completion (its output is labeled `llm`). */
  function llmFor(inv: Invocation): { complete(req: Omit<LlmRequest, 'signal'>): Promise<LlmResult> } {
    return {
      complete(req) {
        const provider = o.llm;
        if (!provider) throw new CapError('permission-denied', 'No model provider is configured on this host.');
        return inv.effects
          .call(
            'llm',
            async () => JSON.parse(JSON.stringify(await provider.complete({ ...req, signal: inv.signal }))) as Json,
          )
          .then((r: unknown) => r as LlmResult);
      },
    };
  }

  const tables = o.tables ? tableOperations(o.tables) : undefined;

  /**
   * The `table` capability: file access is checked first, then each call is one recorded effect, so a replay never
   * opens the file. Reads and writes record different kinds, because only what a read returns is tainted.
   */
  function tableFor(inv: Invocation): TableCapability {
    const ops = (file: string, write: boolean): TableCapability => {
      if (!tables) throw new CapError('permission-denied', 'This host has no tables.');
      access.fs(file, 'read');
      if (write) access.fs(file, 'write');
      return tables;
    };
    const record = <T>(kind: string, run: () => Promise<T>): Promise<T> =>
      inv.effects.call(kind, run as () => Promise<never>) as Promise<T>;
    return {
      append: async (req) => {
        const t = ops(req.file, true);
        return record('cap:table.write', () => t.append(req));
      },
      upsert: async (req) => {
        const t = ops(req.file, true);
        return record('cap:table.write', () => t.upsert(req));
      },
      find: async (req) => {
        const t = ops(req.file, false);
        return record('cap:table.read', () => t.find(req));
      },
    };
  }

  /** The `remote` capability: submit once (recorded), then poll the recorded job and record the result. */
  function remoteFor(inv: Invocation, runId: string): { call(req: RemoteRequest): Promise<{ [port: string]: Json }> } {
    return {
      async call(req) {
        const r = o.remote;
        const adapter = r?.adapters[req.adapter];
        if (!r || !adapter)
          throw new CapError('permission-denied', `No remote adapter named ${req.adapter} is installed.`);
        const host = new URL(req.endpoint).hostname;
        const allow = o.permissions.net === false ? [] : o.permissions.net.allow;
        if (allow !== undefined && !allow.some((p) => (p.startsWith('*.') ? host.endsWith(p.slice(1)) : p === host)))
          throw new CapError('remote-host-not-granted', `The flow does not declare network access to ${host}.`);
        const clock = o.clock ?? systemClock;
        const failures = Number((await inv.state.node.get('remote.failures')) ?? 0);
        const key = `sha256:${sha256Hex(new TextEncoder().encode(`${runId}|${inv.activation.node}|${failures}`))}`;
        const sub = await inv.effects.call('remote', async () => ({
          jobId: (
            await adapter.submit({
              endpoint: req.endpoint,
              request: req.request,
              idempotencyKey: key,
              signal: inv.signal,
            })
          ).jobId,
        }));
        inv.onCancel('remote', () => adapter.cancel(sub.jobId));
        return inv.effects.call('remote', async () => {
          try {
            await pollJob(adapter, sub.jobId, {
              clock,
              signal: inv.signal,
              pollMs: r.pollMs ?? 1000,
              timeoutMs: req.timeoutSec * 1000,
              progress: (i) => inv.progress(i),
              preview: async (p) => inv.preview(await inv.blob.put(p.data, p.mime)),
            });
          } catch (e) {
            if (e instanceof RemoteError && e.slug === 'remote-failed')
              inv.state.node.set('remote.failures', failures + 1);
            throw e;
          }
          return (await adapter.result(sub.jobId, { blob: inv.blob, signal: inv.signal })) as never;
        }) as Promise<{ [port: string]: Json }>;
      },
    };
  }

  /** Guarded, credentialed, recorded fetch for one activation. */
  function fetchFor(inv: Invocation): (url: string, init?: FetchInit) => Promise<FetchResponse> {
    const hosts = inv.node.node.needs?.net ?? [];
    return async (url, init) => {
      const auth = init?.auth as Credential | undefined;
      const recd = (await inv.effects.call('fetch', async () => {
        const headers: { [k: string]: string } = { ...init?.headers };
        let target = url;
        // A credential that is placed in the URL must not reach an error message, which is recorded in the log.
        let urlSecret: string | undefined;
        if (auth) {
          // A credential that is itself the URL goes where its owner saved it; any other goes to the host this request names.
          const value = await resolveCredential(o.credentials, auth.$credential);
          if (auth.scheme?.type !== 'url')
            await assertCredentialHost(o.credentials, auth.$credential, new URL(url).hostname);
          const placed = place(auth.scheme, value, url);
          Object.assign(headers, placed.headers);
          target = placed.url;
          if (auth.scheme?.type === 'url') urlSecret = value;
        }
        const scrub = (m: string): string =>
          urlSecret ? m.split(urlSecret).join('[credential]').split(target).join('[credential]') : m;
        let res: Awaited<ReturnType<ReturnType<typeof createEgress>>>;
        const method = (init?.method ?? 'GET').toUpperCase();
        const wire =
          init?.body === undefined || method === 'GET' || method === 'HEAD'
            ? undefined
            : encodeBody(init.body, headers);
        try {
          res = await createEgress(transport, { hosts, allowPrivate: o.allowPrivate, hostKind: 'local', headers })(
            target,
            { method, ...(wire === undefined ? {} : { body: wire }) },
          );
        } catch (e) {
          if (e instanceof CapError) throw urlSecret ? new CapError(e.slug, scrub(e.message), e.grant) : e;
          // A transport failure is recorded too, so replay reproduces it without touching the network.
          return {
            error: { slug: 'net-error', message: scrub(`Network request failed: ${(e as Error).message}`) },
          } as never;
        }
        const body = typeof res.body === 'string' ? res.body : JSON.stringify(res.body ?? null);
        const raw = new TextEncoder().encode(body);
        // Small bodies stay inline in the log; large ones are blobs.
        if (raw.length > FETCH_INLINE_BYTES)
          return {
            status: res.status,
            headers: res.headers ?? {},
            bodyBlob: await inv.blob.put(raw, 'application/octet-stream'),
          } as never;
        return { status: res.status, headers: res.headers ?? {}, body } as never;
      })) as {
        status: number;
        headers: { [k: string]: string };
        body?: string;
        bodyBlob?: unknown;
        error?: { slug: string; message: string };
      };
      if (recd.error) throw new NodeError(recd.error.slug, recd.error.message);
      const rec = {
        status: recd.status,
        headers: recd.headers,
        body: recd.body ?? new TextDecoder().decode(await inv.blob.read(recd.bodyBlob as never)),
      };
      return {
        ok: rec.status >= 200 && rec.status < 300,
        status: rec.status,
        headers: rec.headers,
        text: async () => rec.body,
        json: async () => JSON.parse(rec.body) as Json,
        bytes: async () => new TextEncoder().encode(rec.body),
      };
    };
  }

  async function inline(
    inv: Invocation,
    def: NodeDefinition,
    plan: Plan | undefined,
    runId: string,
    revealed: string[],
  ): Promise<Outcome> {
    const needs = new Set<string>(def.needs ?? []);
    const lg = (l: string) => (m: string) => inv.log(l, m);
    const ctx: Ctx = {
      config: inv.node.config as never,
      signal: inv.signal,
      log: { debug: lg('debug'), info: lg('info'), warn: lg('warn'), error: lg('error') },
      run: { runId: '', nodeId: inv.activation.node, wave: 0, iteration: [], attempt: inv.attempt },
      state: {
        get: async (k) => inv.state.get(k),
        set: async (k, v) => inv.state.set(k, v),
        node: { get: async (k) => inv.state.node.get(k), set: async (k, v) => inv.state.node.set(k, v) },
      },
      now: () => inv.effects.now(),
      random: () => inv.effects.random(),
      randomBytes: async (n) => {
        if (!Number.isInteger(n) || n < 1 || n > 1024)
          throw new RangeError('randomBytes takes a whole number from 1 to 1024.');
        // Recorded as hex, so a replay gets the same bytes and the log never needs a second source.
        const hex = await inv.effects.call('randomBytes', () =>
          bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(n))),
        );
        return hexToBytes(hex);
      },
      sleep: (ms) => sleepFor(inv, ms),
      progress: (i) => inv.progress(i),
      preview: (b) => inv.preview(b as never),
      emit: (outputs) => inv.emit(outputs as never),
      suspend: (r) => Promise.reject(new Suspend(r.kind, r.data, r.timeout)),
      cap: ((name: string) => {
        access.cap(name);
        return name === 'mcp'
          ? mcpFor(inv, plan)
          : name === 'remote'
            ? remoteFor(inv, runId)
            : name === 'llm'
              ? llmFor(inv)
              : name === 'table'
                ? tableFor(inv)
                : o.caps?.[name];
      }) as Ctx['cap'],
      ...(needs.has('net') ? { fetch: fetchFor(inv) } : {}),
      ...(needs.has('secrets:raw')
        ? {
            reveal: async (c: Credential) => {
              const v = await resolveCredential(o.credentials, c.$credential);
              // Kept for the run's trace and prompts; the value itself is never written to the log.
              if (v && !revealed.includes(v)) revealed.push(v);
              return v;
            },
          }
        : {}),
      ...(needs.has('blob')
        ? {
            blob: {
              put: async (d, opts) => {
                if (!(d instanceof Uint8Array)) throw new TypeError('Streaming put is not supported yet.');
                return inv.blob.put(d, opts.mime) as never;
              },
              read: (b) => inv.blob.read(b as never),
              stream: () => {
                throw new CapError('permission-denied', 'ctx.blob.stream is not supported yet.');
              },
            },
          }
        : {}),
      ...(needs.has('fs') && hostFs
        ? {
            fs: {
              readText: async (p) => {
                access.fs(p, 'read');
                return hostFs.readText(p);
              },
              writeText: async (p, d) => {
                access.fs(p, 'write');
                await hostFs.writeText(p, d);
              },
              list: async (p) => {
                access.fs(p, 'read');
                if (!hostFs.list) throw new CapError('permission-denied', 'This host cannot list files.');
                return hostFs.list(p);
              },
              remove: async (p) => {
                access.fs(p, 'write');
                if (!hostFs.remove) throw new CapError('permission-denied', 'This host cannot delete files.');
                await hostFs.remove(p);
              },
            },
          }
        : {}),
    };
    try {
      return { kind: 'completed', outputs: (await def.run(inv.inputs as never, ctx)) as never };
    } catch (e) {
      if (e instanceof Suspend)
        return {
          kind: 'suspended',
          suspend: {
            kind: e.kind,
            ...(e.data === undefined ? {} : { prompt: e.data }),
            ...(e.timeout ? { timeout: e.timeout } : {}),
          },
        };
      throw e;
    }
  }

  const makeHost = (plan?: Plan, runId = 'run', revealed: string[] = []): Host & { dispose(): void } => {
    const sandbox = o.sandbox?.();
    return {
      dispose: () => sandbox?.dispose(),
      clock: o.clock ?? systemClock,
      blobs: o.blobs,
      ...(o.cache ? { cache: o.cache } : {}),
      async execute(inv) {
        const impl = impls[inv.node.type];
        if (!impl) throw new CapError('permission-denied', `No implementation for ${inv.node.type}.`);
        if (impl.executor === 'inline') return inline(inv, impl.def, plan, runId, revealed);
        access.code();
        // A sandboxed type may declare net itself, or a node may list the hosts it reaches in its own `needs.net` (std.code does).
        const needsNet = (impl.needs ?? []).includes('net') || (inv.node.node.needs?.net?.length ?? 0) > 0;
        const opts = {
          ...impl.limits,
          ...(needsNet ? { fetch: fetchHook(inv) } : {}),
          sleep: (ms: number) => sleepFor(inv, ms),
          ...(o.llm && o.permissions.caps.includes('llm')
            ? { llm: (r: unknown) => llmFor(inv).complete(r as never) as Promise<unknown> }
            : {}),
        };
        return sandbox ? sandbox.run(inv, impl.code, opts) : runQuickJs(inv, impl.code, opts);
      },
    };
  };
  /** `ctx.sleep` for inline and sandboxed nodes: one recorded effect on the host clock. */
  async function sleepFor(inv: Invocation, ms: number): Promise<void> {
    if (!Number.isFinite(ms) || ms < 0 || ms > 86_400_000)
      throw new NodeError('bad-sleep', 'A sleep must be between 0 and 86400000 milliseconds.');
    await inv.effects.call('sleep', async () => {
      if (!(await (o.clock ?? systemClock).sleep(ms, inv.signal)))
        throw new NodeError('canceled', 'The sleep was interrupted.');
      return null;
    });
  }
  // QuickJS gets the same guarded fetch, returning the raw record.
  function fetchHook(inv: Invocation): NonNullable<QuickJsOptions['fetch']> {
    const f = fetchFor(inv);
    // Sandboxed code never attaches credentials: `auth` is dropped, so it cannot name a secret.
    return async (url, init) => {
      const { auth: _auth, ...plain } = (init ?? {}) as FetchInit;
      const r = await f(url, plain);
      return { status: r.status, headers: r.headers, body: await r.text() };
    };
  }
  const base = makeHost();
  return {
    host: base,
    dispose: () => base.dispose(),
    forPlan: makeHost,
    info: { permissions: o.permissions, executors },
  };
}

/** Options for `runFlow`: the run options plus a run id, a run store, and whether to resume from the stored log. */
export interface RunFlowOptions extends RunOptions {
  runId?: string;
  store?: RunStore;
  /** Continue `runId` from its stored log. */
  resume?: boolean;
  answer?: RunOptions['answer'];
}

/** Starts or resumes a run, appending every new event to the run store. */
export async function runFlow(plan: Plan, nh: NodeHost, o: RunFlowOptions = {}): Promise<RunHandle> {
  const runId = o.runId ?? 'run';
  const log = o.resume && o.store ? await o.store.load(runId) : undefined;
  const store = o.store;
  // Appends are chained so events land in the file in seq order.
  let chain: Promise<void> = Promise.resolve();
  const secrets = [...(o.secrets ?? [])];
  const bound = nh.forPlan(plan, runId, secrets);
  const run = startRun(
    plan,
    { ...bound, runId },
    {
      ...o,
      secrets,
      ...(log ? { log } : {}),
      onEvent(ev) {
        o.onEvent?.(ev);
        if (store) chain = chain.then(() => store.append(runId, ev));
      },
    },
  );
  return {
    ...run,
    done: run.done.then(async (r) => {
      await chain;
      bound.dispose();
      return r;
    }),
  };
}
