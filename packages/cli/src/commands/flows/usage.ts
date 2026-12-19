// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { z } from 'zod/v4';
import { apiRequest, resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { apiUrlInput } from './shared.js';

export const usage = defineCommand({
  path: ['usage'],
  summary: "Show this month's hosted-flow and AI usage",
  description:
    'Runs and outbound requests used this month against your plan, and when the counters reset. `used` is null when the counter could not be read, which is not the same as zero. On a paid plan it also shows how much of the AI allowance is used, in percent, this month and this week; `aiAllowance` is null on Free, and on a server that does not report it yet.',
  keywords: ['quota', 'limit', 'allowance', 'runs', 'plan', 'billing', 'cloud'],
  examples: [{ cmd: 'initfinity usage', why: 'See how many runs are left this month' }],
  input: z.object({ 'api-url': apiUrlInput }),
  output: z.object({
    apiUrl: z.string(),
    plan: z.string(),
    runs: z.object({ used: z.number().nullable(), limit: z.number() }),
    outbound: z.object({ used: z.number().nullable(), limit: z.number() }),
    resetAt: z.string(),
    aiAllowance: z
      .object({
        monthly: z.object({ percent: z.number(), resetAt: z.string() }),
        weekly: z.object({ percent: z.number(), resetAt: z.string() }),
        binding: z.enum(['month', 'week']),
        notice: z.enum(['none', 'notice75', 'notice90', 'reached']),
      })
      .nullable(),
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
      aiAllowance: data.aiAllowance ?? null,
    };
  },
  render: (d) => {
    const n = (v: number | null) => (v === null ? 'unknown' : String(v));
    const lines = [
      `${d.plan} plan`,
      `Runs:      ${n(d.runs.used)} of ${d.runs.limit}`,
      `Outbound:  ${n(d.outbound.used)} of ${d.outbound.limit}`,
      `Resets:    ${d.resetAt.slice(0, 10)}`,
    ];
    const ai = d.aiAllowance;
    if (ai) {
      const pct = (v: number) => `${Math.max(0, Math.round(v))}% used`;
      lines.push(
        `AI month:  ${pct(ai.monthly.percent)}, resets ${ai.monthly.resetAt.slice(0, 10)}`,
        `AI week:   ${pct(ai.weekly.percent)}, resets ${ai.weekly.resetAt.slice(0, 10)}`,
      );
      const bar = ai.binding === 'week' ? ai.weekly : ai.monthly;
      if (ai.notice === 'reached')
        lines.push(`The AI allowance is used up; it reopens ${bar.resetAt.slice(0, 10)} (UTC).`);
    }
    return lines.join('\n');
  },
});
