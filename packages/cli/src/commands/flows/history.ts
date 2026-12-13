import { z } from 'zod/v4';
import { apiRequest, resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { apiUrlInput, FLOW_ID, fetchFlow, flowRef, liveOutput, resolveRef } from './shared.js';
export const flowsVersions = defineCommand({
  path: ['flows', 'versions'],
  summary: 'List the saved versions of a cloud flow',
  description:
    'Newest first. The cloud keeps a limited number of versions, set by your plan. Each version has an etag; the current one matches the etag `flows pull` prints.',
  keywords: ['history', 'revisions', 'log', 'previous', 'cloud'],
  examples: [{ cmd: 'initfinity flows versions 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c', why: 'Show the saved versions' }],
  input: z.object({
    flow: flowRef,
    limit: z.coerce.number().int().min(1).max(50).default(20).meta({ description: 'Versions to show (1 to 50)' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({
    id: z.string(),
    versions: z.array(
      z.object({ id: z.string(), name: z.string(), etag: z.string(), bytes: z.number(), createdAt: z.string() }),
    ),
  }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:read'],
  untrusted: ['versions[].name'],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { id } = await resolveRef(ctx, apiUrl, input.flow);
    const { data } = await apiRequest(ctx, apiUrl, 'get', '/flows/{id}/versions', {
      params: { path: { id }, query: { limit: input.limit } },
      token: cred.token,
    });
    return { id, versions: data.versions };
  },
  render: (d) =>
    d.versions.length
      ? d.versions
          .map((v) => `${v.createdAt.slice(0, 19).replace('T', ' ')}  ${v.id}  ${v.bytes}B  ${v.name}`)
          .join('\n')
      : 'No saved versions.',
});

export const flowsRestore = defineCommand({
  path: ['flows', 'restore'],
  summary: 'Put an earlier version of a cloud flow back',
  description:
    'Makes the cloud flow match a saved version (ids come from `flows versions`). The version it replaces stays in the history, so a restore can be undone by restoring that one. It does not switch the flow on or off, and changing a live flow needs the flows:deploy scope. A restore that your plan no longer allows (for example a schedule that is now too frequent) is refused with exit 2 and the reason. Local files are not touched: afterwards run `flows pull` to bring the file in step.',
  keywords: ['rollback', 'revert', 'undo', 'previous', 'history', 'cloud'],
  examples: [
    {
      cmd: 'initfinity flows restore 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      why: 'Roll the flow back to that version',
    },
  ],
  input: z.object({
    flow: flowRef,
    version: z.string().meta({ positional: true, description: 'Version id from `flows versions`' }),
    'api-url': apiUrlInput,
  }),
  output: liveOutput.extend({ version: z.string() }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'CONFLICT', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:write'],
  untrusted: ['name'],
  effect: 'write',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { id } = await resolveRef(ctx, apiUrl, input.flow);
    if (!FLOW_ID.test(input.version))
      throw new CliError('USAGE_INVALID_VALUE', `Not a version id: ${input.version}`, {
        pointer: 'version',
        hint: 'Run `initfinity flows versions <flow>` to see ids.',
      });
    // Restoring is a deliberate overwrite, so it starts from whatever the cloud holds now. If-Match
    // still guards the moment between this read and the write.
    const current = await fetchFlow(ctx, apiUrl, cred.token, id);
    const { data } = await apiRequest(ctx, apiUrl, 'post', '/flows/{id}/versions/{versionId}/restore', {
      params: { path: { id, versionId: input.version }, header: { 'If-Match': current.etag } },
      token: cred.token,
    });
    return { id: data.id, name: data.name, enabled: data.enabled, etag: data.etag, version: input.version };
  },
  render: (d) => `Restored "${d.name}" (${d.id}) to version ${d.version}`,
});
