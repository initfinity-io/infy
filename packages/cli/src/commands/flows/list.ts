import { z } from 'zod/v4';
import { apiRequest, resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { apiUrlInput, MAX_PAGES } from './shared.js';

const flowSummary = z.object({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  bytes: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const flowsList = defineCommand({
  path: ['flows', 'list'],
  summary: 'List your flows in the cloud',
  description:
    'Lists hosted flows, newest first, without their contents. Use --all to follow every page (up to 2000 flows).',
  keywords: ['cloud', 'hosted', 'remote', 'account', 'ls'],
  examples: [
    { cmd: 'initfinity flows list', why: 'Show your most recently changed flows' },
    { cmd: 'initfinity flows list --all', why: 'Follow every page instead of the first 50' },
  ],
  input: z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50).meta({ description: 'Flows per page (1 to 100)' }),
    cursor: z.string().optional().meta({ description: 'Continue from a cursor printed by an earlier call' }),
    all: z.boolean().default(false).meta({ description: 'Follow every page' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({ apiUrl: z.string(), flows: z.array(flowSummary), nextCursor: z.string().nullable() }),
  errors: ['AUTH_REQUIRED', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:read'],
  untrusted: ['flows[].name'],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const flows: z.infer<typeof flowSummary>[] = [];
    let cursor = input.cursor;
    for (let page = 0; page < (input.all ? MAX_PAGES : 1); page++) {
      const { data } = await apiRequest(ctx, apiUrl, 'get', '/flows', {
        params: { query: { limit: input.limit, cursor } },
        token: cred.token,
      });
      flows.push(...data.flows);
      cursor = data.nextCursor ?? undefined;
      if (!cursor) break;
    }
    return { apiUrl, flows, nextCursor: cursor ?? null };
  },
  render: (d) => {
    if (d.flows.length === 0) return 'No flows.';
    const lines = d.flows.map((f) => `${f.id}  ${f.enabled ? 'on ' : 'off'}  ${f.updatedAt.slice(0, 10)}  ${f.name}`);
    if (d.nextCursor) lines.push(`More: initfinity flows list --cursor ${d.nextCursor}`);
    return lines.join('\n');
  },
});
