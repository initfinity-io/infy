// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import path from 'node:path';
import { z } from 'zod/v4';
import { findConfig } from './config.js';
import type { CommandContext } from './define.js';

/**
 * Which local file is which hosted flow. Flow ids are per account, so the map is local state kept per API
 * address in `.initfinity/links.json`. The folder gets a `.gitignore` of `*`, so by default none of it is
 * committed; delete that file to share the links, which is only right for a single-account CI setup.
 */
export interface Link {
  id: string;
  /** ETag of the remote copy this file was last in step with. */
  etag: string;
}

const linksFileSchema = z.object({
  version: z.literal(1),
  links: z.record(z.string(), z.record(z.string(), z.object({ id: z.string(), etag: z.string() }))),
});

type LinksFile = z.infer<typeof linksFileSchema>;

export interface LinkStore {
  /** Directory that holds `.initfinity`, and that file paths are relative to. */
  root: string;
  get(apiUrl: string, file: string): Link | undefined;
  set(apiUrl: string, file: string, link: Link): void;
  remove(apiUrl: string, file: string): void;
  save(): Promise<void>;
  rel(file: string): string;
}

export async function openLinks(ctx: CommandContext): Promise<LinkStore> {
  const found = await findConfig(ctx.fs, ctx.cwd);
  const root = found.dir;
  const dir = path.join(root, '.initfinity');
  const file = path.join(dir, 'links.json');
  let data: LinksFile = { version: 1, links: {} };
  if (await ctx.fs.exists(file)) {
    try {
      const parsed = linksFileSchema.safeParse(JSON.parse(await ctx.fs.readText(file)));
      if (parsed.success) data = parsed.data;
    } catch {
      /* an unreadable links file is rebuilt by the next pull */
    }
  }
  const rel = (f: string) => path.relative(root, path.resolve(ctx.cwd, f)).split(path.sep).join('/');
  return {
    root,
    rel,
    get: (apiUrl, f) => data.links[apiUrl]?.[rel(f)],
    set: (apiUrl, f, link) => {
      (data.links[apiUrl] ??= {})[rel(f)] = link;
    },
    remove: (apiUrl, f) => {
      const files = data.links[apiUrl];
      if (!files) return;
      delete files[rel(f)];
      if (Object.keys(files).length === 0) delete data.links[apiUrl];
    },
    save: async () => {
      const ignore = path.join(dir, '.gitignore');
      if (!(await ctx.fs.exists(ignore))) await ctx.fs.writeFile(ignore, '*\n');
      await ctx.fs.writeFile(file, JSON.stringify(data, null, 2) + '\n');
    },
  };
}
