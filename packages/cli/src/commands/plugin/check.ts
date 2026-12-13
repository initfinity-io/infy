// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import path from 'node:path';
import { CATALOG_SCHEMA_VERSION, type Catalog, type CatalogNode, nodeSchema } from '@initfinity/catalog';
import { dataPackageProblems, registryManifestProblems } from '@initfinity/plugin-sdk';
import { z } from 'zod/v4';
import { defineCommand } from '../../define.js';
import { CliError } from '../../errors.js';
import {
  CAPABILITIES,
  catalogRevision,
  type Diagnostic,
  flowInspector,
  folderFiles,
  manifestSchema,
  NODE_DEFAULTS,
  output,
  settingsSchema,
  TYPE_KEY,
} from './shared.js';
export default defineCommand({
  path: ['plugin', 'check'],
  summary: 'Validate a plugin and emit a catalog for initfinity.json',
  description:
    'Reads manifest.json, index.js and the optional nodes.json of a plugin folder. Plugin code is never run; it is only scanned for the exports and API calls the plugin loader expects. With --out, writes a catalog file that you list under extraCatalogs in initfinity.json so `check` knows the plugin nodes. Exits 3 when an error is found.',
  examples: [
    { cmd: 'initfinity plugin check plugins/my-plugin', why: 'Validate a plugin folder' },
    {
      cmd: 'initfinity plugin check plugins/my-plugin --out plugins/my-plugin.catalog.json',
      why: 'Also emit the catalog file for extraCatalogs',
    },
  ],
  input: z.object({
    dir: z.string().default('.').meta({ positional: true, description: 'Plugin folder (default: current directory)' }),
    out: z.string().optional().meta({ description: 'Write the catalog file here when the plugin has no errors' }),
  }),
  output,
  errors: ['NOT_FOUND'],
  scopes: [],
  effect: 'write',
  idempotent: true,
  exitCode: (d) => (d.summary.errors > 0 ? 3 : 0),
  handler: async (input, ctx) => {
    const dir = path.resolve(ctx.cwd, input.dir);
    if (!(await ctx.fs.isDirectory(dir)))
      throw new CliError('NOT_FOUND', `${input.dir} is not a folder`, { pointer: input.dir });
    const diagnostics: Diagnostic[] = [];
    const add = (severity: Diagnostic['severity'], code: string, message: string, file: string) =>
      diagnostics.push({ severity, code, message, file });

    // A template pack (manifest kind "data") has flows and no code; check it the way the registry will.
    const manifestPath = path.join(dir, 'manifest.json');
    if (await ctx.fs.exists(manifestPath)) {
      let probe: Record<string, unknown> | undefined;
      try {
        const parsed = z.record(z.string(), z.unknown()).safeParse(JSON.parse(await ctx.fs.readText(manifestPath)));
        if (parsed.success) probe = parsed.data;
      } catch {
        /* reported below */
      }
      if (probe && probe.kind === 'data') {
        const report = dataPackageProblems(
          probe,
          await folderFiles(ctx.fs, dir),
          flowInspector((await import('@initfinity/nodes-std')).stdRegistry()),
        );
        for (const m of report.problems) add('error', 'invalid-template-pack', m, 'manifest.json');
        for (const m of registryManifestProblems(probe))
          add('warning', 'registry-manifest', `${m}; the catalog refuses a pack without it`, 'manifest.json');
        if (!probe.description)
          add('warning', 'missing-description', 'manifest.json has no description', 'manifest.json');
        if (report.hosts.length)
          add(
            'warning',
            'template-hosts',
            `flows contact ${report.hosts.join(', ')}; a person reviews that before the pack is approved`,
            'flows',
          );
        const errors = diagnostics.filter((d) => d.severity === 'error').length;
        return {
          dir,
          ...(typeof probe.name === 'string' ? { name: probe.name } : {}),
          ...(typeof probe.version === 'string' ? { version: probe.version } : {}),
          nodes: [],
          diagnostics,
          summary: { errors, warnings: diagnostics.length - errors },
        };
      }
    }

    // manifest.json
    let name: string | undefined;
    let version: string | undefined;
    let declared: string[] = [];
    let declaredHooks: string[] = [];
    const manifestFile = path.join(dir, 'manifest.json');
    if (!(await ctx.fs.exists(manifestFile)))
      add('error', 'missing-manifest', 'manifest.json is missing', 'manifest.json');
    else {
      let raw: unknown;
      try {
        raw = JSON.parse(await ctx.fs.readText(manifestFile));
      } catch {
        add('error', 'invalid-manifest', 'manifest.json is not valid JSON', 'manifest.json');
      }
      if (raw !== undefined) {
        const parsed = manifestSchema.safeParse(raw);
        if (!parsed.success) {
          for (const i of parsed.error.issues)
            add('error', 'invalid-manifest', `${i.path.join('.') || 'manifest'}: ${i.message}`, 'manifest.json');
        } else {
          ({ name, version } = parsed.data);
          declared = parsed.data.capabilities ?? [];
          declaredHooks = parsed.data.hooks ?? [];
          if (parsed.data.settings !== undefined) {
            const st = settingsSchema.safeParse(parsed.data.settings);
            if (!st.success) {
              for (const i of st.error.issues)
                add('error', 'invalid-settings', `settings.${i.path.join('.')}: ${i.message}`, 'manifest.json');
            } else {
              const seen = new Set<string>();
              for (const f of st.data) {
                if (seen.has(f.key))
                  add('error', 'invalid-settings', `settings: key "${f.key}" appears twice`, 'manifest.json');
                seen.add(f.key);
                const ok =
                  f.type === 'boolean'
                    ? typeof f.default === 'boolean'
                    : f.type === 'number'
                      ? typeof f.default === 'number'
                      : typeof f.default === 'string';
                if (!ok)
                  add(
                    'error',
                    'invalid-settings',
                    `settings.${f.key}: default does not fit type ${f.type}`,
                    'manifest.json',
                  );
                if (f.type === 'select' && !f.options)
                  add('error', 'invalid-settings', `settings.${f.key}: a select needs options`, 'manifest.json');
                if (/token|password|passwd|secret|api[ _-]?key/i.test(`${f.key} ${f.label}`)) {
                  add(
                    'warning',
                    'secret-setting',
                    `settings.${f.key}: settings are stored unencrypted in the workspace; use the credential flow for secrets`,
                    'manifest.json',
                  );
                }
              }
            }
          }
          for (const problem of registryManifestProblems(parsed.data as Record<string, unknown>))
            add('warning', 'registry-manifest', `${problem}; the catalog refuses a plugin without it`, 'manifest.json');
          if (!parsed.data.description)
            add('warning', 'missing-description', 'manifest.json has no description', 'manifest.json');
        }
      }
    }

    // index.js (scanned, never executed)
    const indexFile = path.join(dir, 'index.js');
    if (!(await ctx.fs.exists(indexFile))) add('error', 'missing-entry', 'index.js is missing', 'index.js');
    else {
      const src = await ctx.fs.readText(indexFile);
      if (
        !/export\s+(?:async\s+)?function\s+register\b|export\s+(?:const|let)\s+register\b|export\s*\{[^}]*\bregister\b/.test(
          src,
        )
      ) {
        add('error', 'missing-register', 'index.js must export a register(api) function', 'index.js');
      }
      if (
        !/export\s+(?:const|let|var)\s+manifest\b|export\s*\{[^}]*\bmanifest\b/.test(src) &&
        !(await ctx.fs.exists(manifestFile))
      ) {
        add('warning', 'missing-manifest-export', 'index.js does not export a manifest', 'index.js');
      }
      const used = new Set([...src.matchAll(/\bapi\.([a-z]+)\b/g)].map((m) => m[1]));
      for (const cap of CAPABILITIES) {
        if (used.has(cap) && !declared.includes(cap))
          add(
            'warning',
            'undeclared-capability',
            `index.js uses api.${cap} but manifest.json does not list the "${cap}" capability`,
            'index.js',
          );
      }
      const usesSetBody = /\.setBody\s*\(/.test(src);
      const usesBodyBinding = /\{body\.[A-Za-z0-9_-]+\}/.test(src);
      if (usesSetBody && !usesBodyBinding) {
        add(
          'warning',
          'setbody-unbound',
          'index.js calls ctx.setBody but no body widget reads {body.key}; the values are never shown',
          'index.js',
        );
      }
      if (usesBodyBinding && !usesSetBody) {
        add(
          'warning',
          'body-binding-unset',
          'index.js has a {body.key} binding but never calls ctx.setBody; the widget stays empty',
          'index.js',
        );
      }
      if (/\.openTab\s*\(/.test(src) && !/target\s*:\s*['"]tab['"]/.test(src)) {
        add(
          'warning',
          'opentab-no-view',
          "index.js calls ui.openTab but registers no view with target: 'tab'; openTab returns false",
          'index.js',
        );
      }
      if (/\bregisterNodeType\s*\(/.test(src)) {
        add(
          'error',
          'removed-api',
          'api.engine.registerNodeType is not available to sandboxed plugins; define nodes with api.nodes.define({ typeKey, display, ports, run })',
          'index.js',
        );
      }
      if (/\bbeforeNodeExecute\b/.test(src) && !declaredHooks.includes('beforeNodeExecute')) {
        add(
          'error',
          'undeclared-hook',
          'index.js taps beforeNodeExecute but manifest.json does not list it under "hooks"; the host refuses the tap',
          'index.js',
        );
      }
      if (/\b(beforeNodeExecute|afterNodeExecute)\b/.test(src) && !declared.includes('outputs')) {
        add(
          'error',
          'undeclared-capability',
          'index.js taps a node hook, which needs the "outputs" capability in manifest.json; the host refuses the tap',
          'index.js',
        );
      }
      if (/\bmodifyNodeDefinitions\b/.test(src)) {
        add(
          'error',
          'removed-api',
          'The modifyNodeDefinitions hook is gone; use api.nodes.patch(typeKey, { display, fields, keywords, example })',
          'index.js',
        );
      }
    }

    // nodes.json
    const nodes: CatalogNode[] = [];
    const nodesFile = path.join(dir, 'nodes.json');
    if (await ctx.fs.exists(nodesFile)) {
      let raw: unknown;
      try {
        raw = JSON.parse(await ctx.fs.readText(nodesFile));
      } catch {
        add('error', 'invalid-nodes', 'nodes.json is not valid JSON', 'nodes.json');
      }
      if (raw !== undefined) {
        if (!Array.isArray(raw))
          add('error', 'invalid-nodes', 'nodes.json must be an array of node descriptions', 'nodes.json');
        else {
          const seen = new Set<string>();
          raw.forEach((entry, idx) => {
            const label = typeof entry?.typeKey === 'string' ? entry.typeKey : `#${idx + 1}`;
            const parsed = nodeSchema.safeParse({ ...NODE_DEFAULTS, ...(entry as object) });
            if (!parsed.success) {
              for (const i of parsed.error.issues)
                add('error', 'invalid-node', `${label}: ${i.path.join('.') || 'node'}: ${i.message}`, 'nodes.json');
              return;
            }
            const n = parsed.data;
            if (!TYPE_KEY.test(n.typeKey))
              add(
                'error',
                'invalid-type-key',
                `${n.typeKey}: FDL type keys use letters, digits, hyphens and underscores only`,
                'nodes.json',
              );
            else if (
              name &&
              !n.typeKey.startsWith(`${name}-`) &&
              !n.typeKey.startsWith(`${name.replaceAll('-', '_')}_`)
            ) {
              add(
                'warning',
                'unprefixed-type-key',
                `${n.typeKey}: start type keys with "${name}-" so they cannot collide with built-in nodes`,
                'nodes.json',
              );
            }
            if (seen.has(n.typeKey))
              add('error', 'duplicate-type-key', `${n.typeKey} is described twice`, 'nodes.json');
            seen.add(n.typeKey);
            if (n.fields.some((f, i) => n.fields.findIndex((g) => g.key === f.key) !== i))
              add('error', 'duplicate-field', `${n.typeKey}: two fields share a key`, 'nodes.json');
            nodes.push(n);
          });
        }
      }
    } else {
      add(
        'warning',
        'missing-nodes',
        "nodes.json is missing; `initfinity check` will not know this plugin's nodes",
        'nodes.json',
      );
    }

    const errors = diagnostics.filter((d) => d.severity === 'error').length;
    let out: string | undefined;
    if (input.out && errors === 0) {
      const catalog: Catalog = {
        catalogSchema: CATALOG_SCHEMA_VERSION,
        catalogRevision: catalogRevision(nodes),
        appVersion: version ?? '0.0.0',
        generatedAt: new Date().toISOString(),
        lang: 'en',
        nodes,
      };
      out = path.resolve(ctx.cwd, input.out);
      await ctx.fs.writeFile(out, JSON.stringify(catalog, null, 2) + '\n');
    }
    return {
      dir,
      ...(name ? { name } : {}),
      ...(version ? { version } : {}),
      nodes: nodes.map((n) => n.typeKey),
      diagnostics,
      summary: { errors, warnings: diagnostics.length - errors },
      ...(out ? { out } : {}),
    };
  },
  render: (d) => {
    const lines = d.diagnostics.map((x) => `${x.file} ${x.severity} ${x.code}: ${x.message}`);
    lines.push(
      `${d.name ?? 'plugin'}${d.version ? ` ${d.version}` : ''}: ${d.nodes.length} node type${d.nodes.length === 1 ? '' : 's'}, ${d.summary.errors} error${d.summary.errors === 1 ? '' : 's'}, ${d.summary.warnings} warning${d.summary.warnings === 1 ? '' : 's'}`,
    );
    if (d.out) lines.push(`Wrote ${d.out}; add it to "extraCatalogs" in initfinity.json.`);
    return lines.join('\n');
  },
});
