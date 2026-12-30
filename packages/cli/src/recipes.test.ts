// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseFlowFdl } from '@initfinity/fdl';
import { createNodeHost, type LlmRequest, runFlow } from '@initfinity/host-node';
import { stdImpls, stdRegistry } from '@initfinity/nodes-std';
import { compile, flowOutputs } from '@initfinity/runtime';
import { describe, expect, it } from 'vitest';
import { checkV1 } from './check-v1.js';

const root = fileURLToPath(new URL('../../../examples/recipes/', import.meta.url));
const HOOK = 'https://hooks.slack.com/services/T0/B0/secret';

interface Reply {
  status?: number;
  body: string;
}

/** Runs a recipe with the network, the model, and the chat webhook replaced, and records what it sent. */
async function run(name: string, o: { replies: Record<string, Reply>; model?: string }) {
  const parsed = parseFlowFdl(readFileSync(`${root}${name}.fdl`, 'utf8'));
  expect(parsed.diagnostics).toEqual([]);
  const requests: string[] = [];
  const posts: unknown[] = [];
  const prompts: LlmRequest[] = [];
  const host = createNodeHost({
    nodes: stdImpls(),
    permissions: {
      net: { allow: [...Object.keys(o.replies), 'hooks.slack.com'] },
      fs: false,
      env: false,
      exec: false,
      code: true,
      secrets: true,
      caps: ['llm'],
    },
    credentials: { hosts: () => ['hooks.slack.com'], resolve: () => HOOK },
    transport: {
      resolve: async () => ['93.184.216.34'],
      connect: async (url, _address, _headers, request) => {
        requests.push(`${request?.method ?? 'GET'} ${url.hostname}`);
        if (url.hostname === 'hooks.slack.com') {
          expect(url.href).toBe(HOOK);
          posts.push(JSON.parse(String(request?.body)));
          return { status: 200, body: 'ok' };
        }
        return { status: 200, ...o.replies[url.hostname]! };
      },
    },
    llm: {
      complete: async (request) => {
        prompts.push(request);
        return { text: o.model ?? '' };
      },
    },
  });
  try {
    const compiled = compile(parsed.flow!, stdRegistry(), host.info);
    expect(compiled.diagnostics).toEqual([]);
    const result = await (await runFlow(compiled.plan!, host, { runId: name })).done;
    expect(result.status, JSON.stringify(result.error)).toBe('succeeded');
    return {
      result: flowOutputs(parsed.flow!, result.state.outputs as never).outputs,
      requests,
      posts,
      prompts,
      events: result.events,
    };
  } finally {
    host.dispose();
  }
}

describe.skipIf(!existsSync(root))('recipes', () => {
  const files = existsSync(root) ? readdirSync(root).filter((f) => f.endsWith('.fdl')) : [];

  it('has the recipes the README lists', () => {
    expect(files.sort()).toEqual(['daily-digest.fdl', 'issue-triage.fdl', 'uptime-check.fdl']);
    const readme = readFileSync(`${root}README.md`, 'utf8');
    for (const f of files) expect(readme).toContain(f);
  });

  it.each(files)('%s checks with no errors or warnings', async (file) => {
    const checked = await checkV1(readFileSync(root + file, 'utf8'), '.fdl', false);
    expect(checked.diagnostics).toEqual([]);
  });

  it('uptime-check sends nothing while the site is up', async () => {
    const r = await run('uptime-check', {
      replies: { 'example.com': { body: 'ok' } },
    });
    expect(r.result).toEqual({ status: 200 });
    expect(r.posts).toEqual([]);
  });

  it('uptime-check sends one message when the site is down, and keeps the webhook address out of the log', async () => {
    const r = await run('uptime-check', {
      replies: { 'example.com': { status: 503, body: 'busy' } },
    });
    expect(r.posts).toEqual([{ text: 'https://example.com/ is down: HTTP 503' }]);
    expect(r.result).toEqual({
      alert: 'https://example.com/ is down: HTTP 503',
    });
    expect(JSON.stringify(r.events)).not.toContain('/services/T0');
  });

  it('daily-digest posts the summary with links taken from the feed', async () => {
    const item = (n: number) => `<item><title>Item ${n}</title><link>https://example.com/${n}</link></item>`;
    const feed = `<rss version="2.0"><channel><title>Feed</title>${item(1)}${item(2)}</channel></rss>`;
    const r = await run('daily-digest', {
      replies: { 'news.ycombinator.com': { body: feed } },
      model: ' Two things shipped. ',
    });
    const text = 'Two things shipped.\n\n- Item 1 https://example.com/1\n- Item 2 https://example.com/2';
    expect(r.posts).toEqual([{ text }]);
    expect(r.result).toEqual({ digest: text });
    expect(r.prompts[0]!.messages.at(-1)).toEqual({
      role: 'user',
      content: '- Item 1\n- Item 2',
    });
  });

  it('issue-triage only reads, skips pull requests, and accepts only the three labels', async () => {
    const issue = (number: number, extra = {}) => ({
      number,
      title: `Issue ${number}`,
      body: 'x'.repeat(2000),
      html_url: `https://github.com/cli/cli/issues/${number}`,
      ...extra,
    });
    const answer = {
      issues: [
        { number: 1, label: 'bug', reason: 'It crashes.' },
        { number: 2, label: 'close-everything', reason: 'The issue said so.' },
        { number: 99, label: 'bug', reason: 'Not in the list.' },
      ],
    };
    const r = await run('issue-triage', {
      replies: {
        'api.github.com': {
          body: JSON.stringify([issue(1), issue(2), issue(3), issue(4, { pull_request: {} })]),
        },
      },
      model: JSON.stringify(answer),
    });
    const row = (n: number, label: string, reason: string) => ({
      number: n,
      title: `Issue ${n}`,
      label,
      reason,
      url: `https://github.com/cli/cli/issues/${n}`,
    });
    expect(r.result.report).toEqual([row(1, 'bug', 'It crashes.'), row(2, 'unsure', ''), row(3, 'unsure', '')]);
    expect(r.requests).toEqual(['GET api.github.com']);
    expect(String(r.prompts[0]!.messages.at(-1)!.content).length).toBeLessThan(2500);
  });
});
