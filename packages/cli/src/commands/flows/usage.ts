// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { z } from 'zod/v4';
import { apiRequest, resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { apiUrlInput } from './shared.js';

export const usage = defineCommand({
  path: ['usage'],
  summary: "Show this month's hosted-flow usage",
  description:
    'Runs and outbound requests used this month against your plan, and when the counters reset. `used` is null when the counter could not be read, which is not the same as zero.',
  keywords: ['quota', 'limit', 'allowance', 'runs', 'plan', 'billing', 'cloud'],
  examples: [{ cmd: 'initfinity usage', why: 'See how many runs are left this month' }],
  input: z.object({ 'api-url': apiUrlInput }),
  output: z.object({
    apiUrl: z.string(),
    plan: z.string(),
    runs: z.object({ used: z.number().nullable(), limit: z.number() }),
    outbound: z.object({ used: z.number().nullable(), limit: z.number() }),
    resetAt: z.string(),
  }),
  errors: ['AUTH_REQUIRED', 'NETWORK', 'RATE_LIMITED'],
  scopes: ['account:read'],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { data } = await apiRequest(ctx, apiUrl, 'get', '/usage', { token: cred.token });
    return {
      apiUrl,
      plan: data.plan,
      runs: { used: data.used, limit: data.limit },
      outbound: data.outbound,
      resetAt: data.resetAt,
    };
  },
  render: (d) => {
    const n = (v: number | null) => (v === null ? 'unknown' : String(v));
    return `${d.plan} plan\nRuns:      ${n(d.runs.used)} of ${d.runs.limit}\nOutbound:  ${n(d.outbound.used)} of ${d.outbound.limit}\nResets:    ${d.resetAt.slice(0, 10)}`;
  },
});
