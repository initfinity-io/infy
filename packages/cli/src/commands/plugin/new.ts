// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import { z } from 'zod/v4';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import { NAME } from './shared.js';
export const pluginNew = defineCommand({
  path: ['plugin', 'new'],
  summary: 'Scaffold a plugin folder',
  description:
    'Creates manifest.json, index.js, an empty nodes.json and README.md in a new folder named after the plugin. With --data it creates a template pack instead: manifest.json, flows/hello.fdl and README.md.',
  examples: [
    {
      cmd: 'initfinity plugin new acme-tools',
      why: 'Create plugins/acme-tools, or ./acme-tools when there is no plugins folder',
    },
    { cmd: 'initfinity plugin new acme-recipes --data', why: 'Create a template pack of starter flows' },
  ],
  input: z.object({
    name: z.string().meta({ positional: true, description: 'Plugin name: lowercase letters, digits and hyphens' }),
    out: z.string().optional().meta({
      alias: 'o',
      description: 'Folder to create (default plugins/<name> when plugins/ exists, otherwise <name>)',
    }),
    force: z.boolean().default(false).meta({ description: 'Write into a folder that already has a manifest.json' }),
    data: z
      .boolean()
      .default(false)
      .meta({ description: 'Scaffold a template pack (starter flows, no code) instead of a plugin' }),
  }),
  output: z.object({ dir: z.string(), files: z.array(z.string()) }),
  errors: ['USAGE_INVALID_VALUE', 'CONFLICT'],
  scopes: [],
  effect: 'write',
  idempotent: false,
  handler: async (input, ctx) => {
    if (!NAME.test(input.name)) {
      throw new CliError('USAGE_INVALID_VALUE', `"${input.name}" is not a valid plugin name`, {
        pointer: 'name',
        hint: 'Use lowercase letters, digits and hyphens, starting with a letter.',
      });
    }
    const rel =
      input.out ??
      ((await ctx.fs.isDirectory(path.resolve(ctx.cwd, 'plugins'))) ? path.join('plugins', input.name) : input.name);
    const dir = path.resolve(ctx.cwd, rel);
    if (!input.force && (await ctx.fs.exists(path.join(dir, 'manifest.json')))) {
      throw new CliError('CONFLICT', `${rel}/manifest.json already exists`, {
        pointer: rel,
        hint: 'Pick another name or pass --force.',
      });
    }
    const files: Record<string, string> = input.data
      ? {
          'manifest.json':
            JSON.stringify(
              {
                name: input.name,
                version: '0.1.0',
                kind: 'data',
                description: 'Describe the starter flows in this pack',
                license: 'MIT',
                security: 'you@example.com',
                templates: [
                  {
                    id: 'hello',
                    file: 'flows/hello.fdl',
                    category: 'utilities',
                    trigger: 'manual',
                    credentials: [],
                    title: { en: 'Hello flow' },
                    description: { en: 'Shows a greeting in the log.' },
                  },
                ],
              },
              null,
              2,
            ) + '\n',
          'flows/hello.fdl':
            '#fdl 1\nflow "Hello flow"\ngreeting(std.const) value="Hello"\nlog(std.log)\ngreeting.out -> log.in\n',
          'README.md': `# ${input.name}\n\nAn Initfinity template pack: starter flows with no code.\n\n- \`manifest.json\` lists each template (id, file, category, trigger, credentials, title and description). English is required; \`de\` and \`es\` are optional.\n- \`flows/*.fdl\` are the flows. They may use built-in nodes only, hold no secrets, and cannot use code nodes.\n\nCheck and pack it:\n\n\`\`\`sh\ninitfinity plugin check .\ninitfinity plugin pack .\n\`\`\`\n`,
        }
      : {
          'manifest.json':
            JSON.stringify(
              {
                name: input.name,
                version: '0.1.0',
                description: 'Describe what this plugin adds',
                license: 'MIT',
                security: 'you@example.com',
                apiVersion: '0.1.0',
                capabilities: ['commands', 'notifications'],
              },
              null,
              2,
            ) + '\n',
          'index.js': `export const manifest = {
  name: '${input.name}',
  version: '0.1.0',
  description: 'Describe what this plugin adds',
  apiVersion: '0.1.0',
  capabilities: ['commands', 'notifications'],
};

/** @param {import('@initfinity/plugin-sdk').PluginAPI} api Every call returns a promise. */
export async function register(api) {
  await api.commands.register('${input.name}-hello', () => api.notifications.toast('Hello from ${input.name}'), 'Show a greeting');
}

// Optional: everything registered above is removed when the plugin stops.
export async function dispose() {}
`,
          'nodes.json': '[]\n',
          'README.md': `# ${input.name}\n\nAn Initfinity plugin.\n\n- \`manifest.json\` names and versions the plugin. Change \`license\` to the license users get and \`security\` to where people should report a security problem: the catalog requires both.\n- \`index.js\` exports \`manifest\` and \`register(api)\`; the plugin runs in a sandbox frame, so every \`api\` call is async and UI is declarative. Types: \`@initfinity/plugin-sdk\`.\n- \`nodes.json\` describes the node types the plugin adds, so \`initfinity check\` and editors know them. Each entry needs a \`typeKey\` starting with \`${input.name}-\` and a \`label\`; ports, fields and keywords are optional.\n\nCheck it and emit a catalog:\n\n\`\`\`sh\ninitfinity plugin check . --out ${input.name}.catalog.json\n\`\`\`\n\nThen list that file under \`extraCatalogs\` in \`initfinity.json\`.\n`,
        };
    for (const [file, text] of Object.entries(files)) await ctx.fs.writeFile(path.join(dir, file), text);
    return { dir: rel, files: Object.keys(files) };
  },
  render: (d) => `Created ${d.dir} (${d.files.join(', ')})`,
});
