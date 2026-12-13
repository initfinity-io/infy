import { z } from 'zod/v4';
import { apiRequest, resolveApiUrl, resolveCredential } from '../../api.js';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { apiUrlInput, flowRef, liveOutput, resolveRef } from './shared.js';

function liveCommand(enable: boolean) {
  const verb = enable ? 'enable' : 'disable';
  return defineCommand({
    path: ['flows', verb],
    summary: enable ? 'Switch a cloud flow on' : 'Switch a cloud flow off',
    description: enable
      ? 'Makes the flow live: its triggers and schedules start working and it counts against your hosted-flow slots. Given a linked file, it switches on only if the cloud copy is still the one you last pushed or pulled (exit 6 otherwise), so CI turns on exactly what it pushed. Refused with exit 3 when the flow cannot go live (missing credential, unsafe code node, plan limit).'
      : 'Switches the flow off: triggers and schedules stop, and the hosted-flow slot is freed. The flow and its history are kept.',
    keywords: enable
      ? ['go live', 'deploy', 'activate', 'host', 'publish', 'start', 'turn on', 'cloud']
      : ['undeploy', 'stop', 'pause', 'deactivate', 'turn off', 'cloud'],
    examples: [
      {
        cmd: `initfinity flows ${verb} 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c`,
        why: enable ? 'Make the flow live' : 'Switch the flow off',
      },
    ],
    input: z.object({ flow: flowRef, 'api-url': apiUrlInput }),
    output: liveOutput,
    errors: [
      'AUTH_REQUIRED',
      'NOT_FOUND',
      'CONFLICT',
      'DEPLOY_BLOCKED',
      'NETWORK',
      'RATE_LIMITED',
      'USAGE_INVALID_VALUE',
    ],
    scopes: ['flows:deploy'],
    untrusted: ['name'],
    effect: 'write',
    idempotent: true,
    handler: async (input, ctx) => {
      const apiUrl = resolveApiUrl(ctx, input['api-url']);
      const cred = await resolveCredential(ctx, apiUrl);
      const ref = await resolveRef(ctx, apiUrl, input.flow);
      // A linked file pins the switch-on to the version it was last in step with.
      if (enable && ref.file && ref.etag === '') {
        throw new CliError('CONFLICT', `${input.flow} is not in step with its cloud flow`, {
          hint: `Run \`initfinity flows diff ${input.flow}\`, then push or pull, and enable it again.`,
          pointer: input.flow,
        });
      }
      const { data } = await apiRequest(ctx, apiUrl, 'post', enable ? '/flows/{id}/deploy' : '/flows/{id}/undeploy', {
        params: { path: { id: ref.id }, header: enable && ref.etag ? { 'If-Match': ref.etag } : {} },
        token: cred.token,
      });
      return { id: data.id, name: data.name, enabled: data.enabled, etag: data.etag };
    },
    render: (d) => `${d.enabled ? 'Switched on' : 'Switched off'} "${d.name}" (${d.id})`,
  });
}

export const flowsEnable = liveCommand(true);

export const flowsDisable = liveCommand(false);

const publicUrl = (apiUrl: string, path: string): string => {
  try {
    return new URL(path, apiUrl).toString();
  } catch {
    return path;
  }
};

export const flowsPublish = defineCommand({
  path: ['flows', 'publish'],
  summary: 'Put a snapshot of a cloud flow on a public page',
  description:
    'Publishes the saved cloud flow at a public address (initfinity.io/f/<your-subdomain>/<slug>) where anyone can view and fork it. It is a snapshot of the flow as stored in the cloud now, not of a local file: run `flows push` first if you have local edits. The page does not run the flow and does not include credential values. Publishing the same --slug again replaces the page and sends it back to review. Refused with exit 3 when the flow cannot be published (a plaintext secret in a field, no subdomain set in your account, the published-page limit, or a flow that belongs to an organization). Needs the flows:publish scope, which no login preset includes.',
  keywords: ['share', 'public', 'page', 'fork', 'gallery', 'link', 'cloud'],
  examples: [
    {
      cmd: 'initfinity flows publish 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c --slug daily-digest',
      why: 'Publish the flow at /f/<you>/daily-digest',
    },
    {
      cmd: 'initfinity flows publish 3f2a9c4e-1b7d-4e55-9a0c-7d1e2f3a4b5c --slug daily-digest --title "Daily digest" --description "Emails me the news"',
      why: 'Set the page title and description',
    },
  ],
  input: z.object({
    flow: flowRef,
    slug: z.string().meta({ description: 'Page address segment: 3 to 30 lowercase letters, digits or hyphens' }),
    title: z.string().max(120).optional().meta({ description: 'Page title (default: the flow name)' }),
    description: z.string().max(500).optional().meta({ description: 'Short description shown on the page' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({ id: z.string(), slug: z.string(), title: z.string(), url: z.string() }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'PUBLISH_BLOCKED', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:publish'],
  untrusted: ['title'],
  effect: 'write',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { id } = await resolveRef(ctx, apiUrl, input.flow);
    const { data } = await apiRequest(ctx, apiUrl, 'post', '/flows/{id}/publish', {
      params: { path: { id } },
      body: {
        slug: input.slug,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
      },
      token: cred.token,
    });
    ctx.log('note: this page is public; anyone with the link can view and fork the flow as it is stored in the cloud.');
    return { id, slug: data.slug, title: data.title, url: publicUrl(apiUrl, data.url) };
  },
  render: (d) => `Published "${d.title}" at ${d.url}`,
});

export const flowsPublished = defineCommand({
  path: ['flows', 'published'],
  summary: 'List your public pages',
  description:
    'Lists the pages you have published, newest edit first, with their public address and whether an admin has approved them for search engines. Shows no flow content. Use the slug with `flows unpublish`. A token limited to specific flows cannot list pages (exit 4).',
  keywords: ['public', 'pages', 'shared', 'list', 'slug', 'cloud'],
  examples: [{ cmd: 'initfinity flows published', why: 'See which flows are public and their addresses' }],
  input: z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50).meta({ description: 'Most pages to list (1 to 100)' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({
    pages: z.array(
      z.object({
        slug: z.string(),
        title: z.string(),
        description: z.string().nullable(),
        url: z.string().nullable(),
        status: z.string(),
        reviewed: z.boolean(),
        updatedAt: z.string(),
      }),
    ),
  }),
  errors: ['AUTH_REQUIRED', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:read'],
  untrusted: ['pages.title', 'pages.description'],
  effect: 'read',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { data } = await apiRequest(ctx, apiUrl, 'get', '/published', {
      params: { query: { limit: input.limit } },
      token: cred.token,
    });
    return {
      pages: data.pages.map((p) => ({
        ...p,
        url: p.url === null ? null : publicUrl(apiUrl, p.url),
        updatedAt: String(p.updatedAt),
      })),
    };
  },
  render: (d) =>
    d.pages.length === 0
      ? 'No published pages'
      : d.pages
          .map(
            (p) =>
              `${p.slug}  ${p.url ?? '(no subdomain)'}  ${p.status}${p.reviewed ? '' : ', in review'}  "${p.title}"`,
          )
          .join('\n'),
});

export const flowsUnpublish = defineCommand({
  path: ['flows', 'unpublish'],
  summary: 'Take a public page down',
  description:
    'Removes the public page with this slug. The flow itself is untouched, and you can publish it again later. Links to the page stop working at once; copies that people already forked stay theirs.',
  keywords: ['unshare', 'public', 'page', 'remove', 'cloud'],
  examples: [{ cmd: 'initfinity flows unpublish daily-digest', why: 'Take /f/<you>/daily-digest down' }],
  input: z.object({
    slug: z.string().meta({ positional: true, description: 'The page slug used when publishing' }),
    'api-url': apiUrlInput,
  }),
  output: z.object({ slug: z.string(), unpublished: z.literal(true) }),
  errors: ['AUTH_REQUIRED', 'NOT_FOUND', 'NETWORK', 'RATE_LIMITED', 'USAGE_INVALID_VALUE'],
  scopes: ['flows:publish'],
  effect: 'write',
  idempotent: true,
  handler: async (input, ctx) => {
    const apiUrl = resolveApiUrl(ctx, input['api-url']);
    const cred = await resolveCredential(ctx, apiUrl);
    const { data } = await apiRequest(ctx, apiUrl, 'delete', '/published/{slug}', {
      params: { path: { slug: input.slug } },
      token: cred.token,
    });
    return { slug: data.slug, unpublished: data.unpublished };
  },
  render: (d) => `Unpublished ${d.slug}`,
});
