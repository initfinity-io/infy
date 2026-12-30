// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { expect, it } from 'vitest';
import { testContext } from '../testing.js';
import { createRegistry } from './index.js';

it.each(['while', 'before'])('a stop %s the model is answering cancels the run', async (when) => {
  const stop = new AbortController();
  if (when === 'before') stop.abort();
  const ctx = {
    ...testContext({ '/work/f.fdl': '#fdl 1\nflow "F"\nask(std.llm) userPrompt="hi"\n' }),
    signal: stop.signal,
    runStore: { append: async () => {}, load: async () => [], list: async () => [] },
    env: { INFY_LLM_MODEL: 'm', INFY_LLM_BASE_URL: 'http://models.example.test/v1' },
    // A server that never answers, as a slow local model looks at first.
    llmFetch: (_url: string, init: { signal?: AbortSignal }) => {
      setTimeout(() => stop.abort(), 20);
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    },
  } as never as ReturnType<typeof testContext>;
  const r = await createRegistry().run(['run', 'f.fdl', '--allow-llm'], ctx);
  expect((r.envelope as { data?: unknown }).data).toMatchObject({ status: 'canceled' });
  expect(r.exit).toBe(12);
});
