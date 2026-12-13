// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { CatalogNode } from '@initfinity/catalog';
import { parseFlowFdl } from '@initfinity/fdl';
import type { stdRegistry } from '@initfinity/nodes-std';
import { FLOW_FILE, type FlowInspector, PACKAGE_FILES, summarizeFlow1 } from '@initfinity/plugin-sdk';
import { z } from 'zod/v4';
import type { FileSystem } from '../../fs.js';
export const CAPABILITIES = [
  'ui',
  'engine',
  'commands',
  'settings',
  'hotkeys',
  'fs',
  'events',
  'clipboard',
  'credentials',
  'notifications',
  'outputs',
  'canvas',
  'rooms',
  'assistant',
] as const;

export const NAME = /^[a-z][a-z0-9-]*$/;

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const NETWORK_HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const TYPE_KEY = /^[A-Za-z0-9_-]+$/;

export const manifestSchema = z.looseObject({
  name: z.string().regex(NAME, 'must be kebab-case: lowercase letters, digits and hyphens, starting with a letter'),
  version: z.string().regex(SEMVER, 'must be a semver version such as 1.0.0'),
  description: z.string().optional(),
  author: z.string().optional(),
  license: z.string().max(100).optional(),
  security: z.string().max(200).optional(),
  apiVersion: z.string().optional(),
  capabilities: z.array(z.enum(CAPABILITIES)).optional(),
  hooks: z.array(z.enum(['beforeNodeExecute'])).optional(),
  settings: z.unknown().optional(),
  network: z
    .array(
      z
        .string()
        .regex(
          NETWORK_HOST,
          'must be an exact hostname such as api.example.com (no wildcard, IP address, port or path)',
        ),
    )
    .optional(),
});

const SETTING_KEY = /^[A-Za-z0-9_-]{1,32}$/;

const settingField = z.looseObject({
  key: z.string().regex(SETTING_KEY, 'must be letters, digits, hyphens or underscores (up to 32)'),
  type: z.enum(['boolean', 'string', 'number', 'select', 'color']),
  label: z.string().min(1).max(80),
  description: z.string().min(1).max(240).optional(),
  default: z.union([z.string(), z.number(), z.boolean()]),
  options: z
    .array(z.looseObject({ value: z.string().min(1).max(80), label: z.string().min(1).max(80) }))
    .min(1)
    .max(20)
    .optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});

export const settingsSchema = z.array(settingField).max(24);

const diagnostic = z.object({
  severity: z.enum(['error', 'warning']),
  code: z.string(),
  message: z.string(),
  file: z.string(),
});

export type Diagnostic = z.infer<typeof diagnostic>;

/** `nodes.json` entries are catalog nodes with the boring parts defaulted. */
export const NODE_DEFAULTS = {
  category: 'processor',
  runsIn: ['browser'],
  keywords: [],
  fields: [],
  ports: [],
  credentials: [],
};

export const output = z.object({
  dir: z.string(),
  name: z.string().optional(),
  version: z.string().optional(),
  nodes: z.array(z.string()),
  diagnostics: z.array(diagnostic),
  summary: z.object({ errors: z.number(), warnings: z.number() }),
  /** Where the catalog was written, when --out is given and there are no errors. */
  out: z.string().optional(),
});

export function catalogRevision(nodes: CatalogNode[]): string {
  return createHash('sha256').update(JSON.stringify(nodes)).digest('hex').slice(0, 16);
}

/** The files of a plugin or template-pack folder that go into a package. */
export async function folderFiles(fs: FileSystem, dir: string): Promise<Record<string, Uint8Array>> {
  const files: Record<string, Uint8Array> = {};
  for (const name of PACKAGE_FILES) {
    const file = path.join(dir, name);
    if (await fs.exists(file)) files[name] = await fs.readFile(file);
  }
  const flows = path.join(dir, 'flows');
  if (await fs.isDirectory(flows)) {
    for (const e of await fs.readdir(flows)) {
      const rel = `flows/${e.name}`;
      if (!e.isDirectory && FLOW_FILE.test(rel)) files[rel] = await fs.readFile(path.join(flows, e.name));
    }
  }
  return files;
}

/**
 * Reads one template flow the way the registry will: strict FDL 1, built-in node types, literal hosts, embedded secrets.
 * The headless registry knows the `std.*` types; an `app.*` type (an editor-only node) is accepted by name, since the
 * registry that publishes the pack holds the full list.
 */
export function flowInspector(std: ReturnType<typeof stdRegistry>): FlowInspector {
  return (fdl) => {
    const result = parseFlowFdl(fdl, { strict: true });
    const problems = result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message);
    return summarizeFlow1(
      result.flow,
      (type) => std.resolve(type) !== undefined || /^app\.[a-z][a-z0-9.-]*$/.test(type),
      problems,
    );
  };
}
