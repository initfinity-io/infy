// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { z } from 'zod/v4';
import { apiRequest, resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { apiUrlInput, flowRef, resolveRef } from './shared.js';

export const flowsWebhookTokenStatus = defineCommand({
  path: ['flows', 'webhook-token', 'status'],
  summary: 'Say whether a cloud flow has a webhook address',
  description:
    'Reports whether the flow has a live webhook token, with its first characters (to tell tokens apart), when it was made, and when it was last called. It never shows the address: that is shown once, by `flows webhook-token new`, and only a hash is kept.',
  keywords: ['webhook', 'trigger', 'url', 'infy.run', 'token', 'cloud'],
  examples: [
    {
      cmd: 'initfinity flows webhook-token status 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c',
      why: 'Check whether the flow can be called by webhook',
    },
  ],
  input: z.object({ flow: flowRef, 'api-url': apiUrlInput }),
  output: z.object({
    exists: z.boolean(),
    prefix: z.string().optional(),
    createdAt: z.string().optional(),
    lastUsedAt: z.string().nullable().optional(),
  }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:read'],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const ref = await resolveRef(ctx, apiUrl, input.flow);
    const { data } = await apiRequest(ctx, apiUrl, 'get', '/flows/{id}/webhook-token', {
      params: { path: { id: ref.id } },
      token: cred.token,
    });
    return {
      exists: data.exists,
      ...(data.prefix !== undefined ? { prefix: data.prefix } : {}),
      ...(data.createdAt !== undefined ? { createdAt: String(data.createdAt) } : {}),
      ...(data.lastUsedAt !== undefined
        ? { lastUsedAt: data.lastUsedAt === null ? null : String(data.lastUsedAt) }
        : {}),
    };
  },
  render: (d) =>
    d.exists
      ? `Webhook token ${d.prefix ?? ''} made ${d.createdAt ?? 'at an unknown time'}, ${d.lastUsedAt ? `last called ${d.lastUsedAt}` : 'never called'}`
      : 'No webhook token',
});

export const flowsWebhookTokenNew = defineCommand({
  path: ['flows', 'webhook-token', 'new'],
  summary: 'Make a webhook address for a cloud flow, or replace the current one',
  description:
    "Creates the flow's secret address on infy.run and prints it once: only a hash is kept, so it cannot be shown again. If the flow already has an address, the old one stops working at once, so anything calling it must be updated. Treat the address as a password. It needs the flows:deploy scope. A flow made live by an approved bundle already has an address; use `status` to check before replacing it.",
  keywords: ['webhook', 'trigger', 'url', 'infy.run', 'token', 'rotate', 'cloud'],
  examples: [
    {
      cmd: 'initfinity flows webhook-token new 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c',
      why: 'Get an address that starts the flow when called',
    },
  ],
  input: z.object({ flow: flowRef, 'api-url': apiUrlInput }),
  output: z.object({ id: z.string(), prefix: z.string(), url: z.string() }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:deploy'],
  effect: 'write',
  idempotent: false,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const ref = await resolveRef(ctx, apiUrl, input.flow);
    const { data } = await apiRequest(ctx, apiUrl, 'post', '/flows/{id}/webhook-token', {
      params: { path: { id: ref.id } },
      token: cred.token,
    });
    ctx.log('note: this address is shown once and works for anyone who has it.');
    return { id: ref.id, prefix: data.prefix, url: data.url };
  },
  render: (d) => d.url,
});

export const flowsWebhookTokenRevoke = defineCommand({
  path: ['flows', 'webhook-token', 'revoke'],
  summary: "Turn a cloud flow's webhook address off",
  description:
    "Revokes the flow's webhook token: the address stops working at once. Schedules and manual runs are unaffected. Exits 0 with revoked false when there was no live token.",
  keywords: ['webhook', 'trigger', 'revoke', 'delete', 'token', 'cloud'],
  examples: [
    {
      cmd: 'initfinity flows webhook-token revoke 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c',
      why: 'Stop the flow from being called by webhook',
    },
  ],
  input: z.object({ flow: flowRef, 'api-url': apiUrlInput }),
  output: z.object({ id: z.string(), revoked: z.boolean() }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:deploy'],
  effect: 'write',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const ref = await resolveRef(ctx, apiUrl, input.flow);
    const { data } = await apiRequest(ctx, apiUrl, 'delete', '/flows/{id}/webhook-token', {
      params: { path: { id: ref.id } },
      token: cred.token,
    });
    return { id: ref.id, revoked: data.revoked };
  },
  render: (d) => (d.revoked ? 'Webhook address revoked' : 'There was no live webhook token'),
});
