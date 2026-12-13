// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { type Diagnostic, validateFlow } from '@initfinity/flow-schema';
import { canonicalJson, sha256Hex } from '@initfinity/runtime';
import type { ProjectFs } from './fs.js';

/** The format tag of a builder lock file. */
export const LOCK_FORMAT = 'initfinity.builder-lock/1';

/**
 * The lock written beside a built flow: hashes of the builder source and of the flow JSON it produced, so a hand
 * edit of the output is noticed.
 */
export interface BuilderLock {
  format: typeof LOCK_FORMAT;
  builderSourceHash: string;
  outputJsonHash: string;
}

/**
 * Options for `build`: the project file system, the builder source, the output path, a function that runs the
 * builder, and whether to overwrite.
 */
export interface BuildOptions {
  fs: ProjectFs;
  /** The builder source file; its bytes are hashed, never executed here. */
  source: string;
  /** The flow JSON this build owns. The lock sits beside it. */
  out: string;
  /** Runs the builder and returns the flow it describes. The host decides how (a worker, a child process). */
  run(source: string): Promise<unknown>;
  force?: boolean;
}

/**
 * The result of a build: whether it succeeded, whether it replaced an existing file, any diagnostics, and the new
 * lock.
 */
export interface BuildResult {
  ok: boolean;
  overwritten: boolean;
  diagnostics: Diagnostic[];
  lock?: BuilderLock;
}

/**
 * `<flow>.builder.lock` beside `<flow>.json`.
 * @internal
 */
export const lockPath = (out: string): string => `${out.replace(/\.json$/, '')}.builder.lock`;

const sortKeys = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sortKeys)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
        )
      : v;
/** Sorted keys, two-space indent, one trailing newline: the same flow always gives the same bytes. */
export const flowText = (flow: unknown): string => `${JSON.stringify(sortKeys(flow), null, 2)}\n`;

const diag = (
  code: string,
  slug: string,
  severity: Diagnostic['severity'],
  message: string,
  path?: string,
): Diagnostic => ({ code, slug, severity, message, ...(path ? { path } : {}) });

async function readLock(fs: ProjectFs, out: string): Promise<BuilderLock | undefined> {
  const text = await fs.read(lockPath(out));
  if (text === undefined) return undefined;
  try {
    const l: unknown = JSON.parse(text);
    return typeof l === 'object' &&
      l !== null &&
      'format' in l &&
      l.format === LOCK_FORMAT &&
      'builderSourceHash' in l &&
      typeof l.builderSourceHash === 'string' &&
      'outputJsonHash' in l &&
      typeof l.outputJsonHash === 'string'
      ? { format: LOCK_FORMAT, builderSourceHash: l.builderSourceHash, outputJsonHash: l.outputJsonHash }
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `infy build`: run the builder twice and require identical flows (ids must be author-given),
 * refuse to replace JSON that differs from the lock unless `force`, then write the JSON and the lock.
 * The layout file is never written.
 */
export async function build(o: BuildOptions): Promise<BuildResult> {
  const source = await o.fs.read(o.source);
  if (source === undefined)
    return {
      ok: false,
      overwritten: false,
      diagnostics: [diag('IF1401', 'builder-drift', 'error', `Builder source ${o.source} was not found.`, o.source)],
    };
  const first = await o.run(source);
  const second = await o.run(source);
  const { flow, diagnostics } = validateFlow(first);
  const errors = diagnostics.filter((d) => d.severity === 'error');
  if (!flow || errors.length > 0) return { ok: false, overwritten: false, diagnostics: errors };
  if (canonicalJson(first) !== canonicalJson(second)) {
    return {
      ok: false,
      overwritten: false,
      diagnostics: [
        diag(
          'IF1406',
          'builder-unstable-ids',
          'error',
          'Two runs of the builder produced different flows. Give every node an id you wrote, not one generated from a counter, the clock or randomness.',
          o.source,
        ),
      ],
    };
  }
  const existing = await o.fs.read(o.out);
  const lock = await readLock(o.fs, o.out);
  const edited = existing !== undefined && sha256Hex(existing) !== lock?.outputJsonHash;
  if (edited && !o.force) {
    return {
      ok: false,
      overwritten: false,
      diagnostics: [
        diag(
          'IF1401',
          'builder-drift',
          'error',
          `${o.out} differs from the last build. Run with --force to replace it, or move your edits into the builder.`,
          o.out,
        ),
      ],
    };
  }
  const text = flowText(flow);
  const next: BuilderLock = {
    format: LOCK_FORMAT,
    builderSourceHash: sha256Hex(source),
    outputJsonHash: sha256Hex(text),
  };
  await o.fs.write(o.out, text);
  await o.fs.write(lockPath(o.out), flowText(next));
  return { ok: true, overwritten: edited, diagnostics: [], lock: next };
}

/** `infy check` for a built flow: warn IF1401 when the builder source or the JSON changed since the lock. Never runs the builder. */
export async function checkBuilder(o: { fs: ProjectFs; source: string; out: string }): Promise<Diagnostic[]> {
  const lock = await readLock(o.fs, o.out);
  if (!lock) return [];
  const out: Diagnostic[] = [];
  const source = await o.fs.read(o.source);
  if (source !== undefined && sha256Hex(source) !== lock.builderSourceHash)
    out.push(
      diag('IF1401', 'builder-drift', 'warning', `${o.source} changed since the last build. Run infy build.`, o.source),
    );
  const json = await o.fs.read(o.out);
  if (json !== undefined && sha256Hex(json) !== lock.outputJsonHash)
    out.push(
      diag(
        'IF1401',
        'builder-drift',
        'warning',
        `${o.out} changed since the last build. Run infy build --force to regenerate it, or move the edit into the builder.`,
        o.out,
      ),
    );
  return out;
}
