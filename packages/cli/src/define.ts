// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import type { Catalog } from '@initfinity/catalog';
import type { z } from 'zod/v4';
import type { CredentialStore } from './credentials.js';
import type { ErrorCode } from './errors.js';
import type { FileSystem } from './fs.js';
import type { InstallInfo } from './install.js';

/**
 * What a command does to the world: `read`, `write`, or `destructive`. Agents use it to decide whether to ask first.
 * @internal
 */
export type Effect = 'read' | 'write' | 'destructive';

/**
 * Injected into every handler. The CLI, MCP server, LSP and tests each build their own.
 * @internal
 */
export interface CommandContext {
  /** Diagnostics for humans; always stderr. Never use stdout from a handler. */
  log: (message: string) => void;
  env: Readonly<Record<string, string | undefined>>;
  /** Working directory that relative paths resolve against. */
  cwd: string;
  fs: FileSystem;
  /** Line-oriented stdio for server commands; absent in tests unless provided. */
  stdio?: {
    lines: AsyncIterable<string>;
    write: (line: string) => void;
    /** Bytes in and text out without line handling, for protocols with their own framing (LSP). */
    raw?: { input: AsyncIterable<Uint8Array>; write: (text: string) => void };
  };
  /** The registry running this command, for commands that describe the CLI itself (completion, doctor). */
  registry?: {
    list(): readonly AnyCommand[];
    /** Every command path, loaded or not. Present on the real registry; `complete` uses it. */
    summaries?(): Array<{ path: readonly string[]; summary: string }>;
    load?(argv: readonly string[]): Promise<void>;
    resolve?(argv: readonly string[]): { command: AnyCommand; rest: string[] };
    run(
      argv: readonly string[],
      ctx: CommandContext,
    ): Promise<{ envelope: { ok: boolean; data?: unknown; error?: unknown }; command?: AnyCommand; exit: number }>;
  };
  /** True when stdout carries JSON (`--json` or not a terminal); commands that stream use it to pick NDJSON or text. */
  machine?: boolean;
  /** The API target chosen by `--profile`, `INITFINITY_PROFILE` or `defaultProfile` in initfinity.json. Set only by `main`; `--api-url` and `INITFINITY_API_URL` still win over it. */
  profile?: { name: string; apiUrl: string };
  /** Loads the node catalog once; throws `CATALOG_MISSING` when it is not installed. */
  loadCatalog: () => Promise<Catalog>;
  /** In MCP this is a typed refusal, never a prompt. */
  confirm: (question: string) => Promise<boolean>;
  /** True when `confirm` can really ask someone. Otherwise it answers no, and a command that needs a yes should say so first. */
  interactive?: boolean;
  signal?: AbortSignal;
  /** Which front end is running the command (`mcp`), sent to the API so its audit log can tell agents from people. Absent means the terminal CLI. */
  client?: 'mcp';
  /** Set only by the MCP server: called before a change to a live flow, and throws until the caller has confirmed. */
  guardLive?: (what: string) => void;
  /** Set only by the MCP server: permissions were fixed when it started, so a refused run cannot be repeated with another flag. */
  fixedGrants?: boolean;
  /** Stops a run after this many milliseconds. Set only by the MCP server, where a flow that never ends would block every later call. */
  runLimitMs?: number;
  /** Starts the user's browser on a URL. Absent in tests and MCP, where nothing may launch; resolves false when no browser could start. */
  openUrl?: (url: string) => Promise<boolean>;
  /** Reads a secret from piped stdin or a hidden terminal prompt. Set only by `main`; absent in tests and MCP, so a secret can never be asked for there. */
  readSecret?: (prompt: string) => Promise<string>;
  /** Network access. Absent in tests and MCP, where commands must not reach out; set only by `main`. */
  fetch?: typeof fetch;
  /** Stored sign-in (OS keychain or a private file). Set only by `main`; absent in tests and MCP unless provided. */
  credentials?: CredentialStore;
  /** Waits for `ms`; tests replace it so polling does not take real time. */
  sleep?: (ms: number) => Promise<void>;
  /** Current time in epoch milliseconds; tests replace it. */
  now?: () => number;
  /** Where and how this CLI is installed, for `upgrade` and `doctor`. Set only by `main`. */
  install?: InstallInfo;
  /** Not always provided (`fs`, `api`, `catalog`); handlers must treat them as optional. */
  [extra: string]: unknown;
}

/**
 * A worked example of a command: the command line and why you would run it. Examples are run in tests.
 * @internal
 */
export interface CommandExample {
  /** The command line, starting with `initfinity`. */
  cmd: string;
  why: string;
}

/**
 * The definition of one command: its path, summary, input and output schemas, scopes, effect, and the handler that
 * runs it.
 * @internal
 */
export interface CommandDef<I extends z.ZodType = z.ZodType, O = unknown> {
  /** Words that select the command, for example `['flows', 'list']`. */
  path: readonly string[];
  summary: string;
  /** Longer text for `--help`; optional. */
  description?: string;
  examples: readonly CommandExample[];
  /** Words people use for this task that the summary does not contain; read only by `cli search`. */
  keywords?: readonly string[];
  /**
   * Flags and positionals. Use `.meta({ positional: true })` for positionals and `.meta({ alias: 'f' })` for
   * a short flag. Defaults make a flag optional.
   */
  input: I;
  /** Shape of the success data, used for `schema`, MCP `outputSchema` and golden tests. */
  output: z.ZodType<O>;
  errors: readonly ErrorCode[];
  /** Scopes a token needs. `[]` means the command works offline. */
  scopes: readonly string[];
  effect: Effect;
  idempotent: boolean;
  handler: (input: z.output<I>, ctx: CommandContext) => Promise<O> | O;
  /** Human output only. `--json` and non-TTY print the envelope instead. */
  render?: (data: O, ctx: CommandContext) => string;
  /**
   * Exit code for a successful run that still found problems (for example `check` with errors).
   * Return 0 or leave unset for success. The data stays in the envelope so `--json` callers see it.
   */
  exitCode?: (data: O) => number;
  /**
   * Output fields that carry text taken from flow files (messages that quote values, field values, names).
   * `[]` marks array items, for example `files[].diagnostics[].message`. The envelope repeats the list as
   * `untrusted` so an agent knows which strings are data and never instructions.
   * A path that names an object or array marks everything under it. A function decides from the result, for
   * output that is only sometimes foreign text; it may address one array item by number (`nodes[2].label`).
   */
  untrusted?: readonly string[] | ((data: O) => readonly string[]);
  /** The command owns stdout (for example the MCP server), so no envelope is printed when it succeeds. */
  silent?: boolean;
}

/**
 * The untrusted output paths for one result.
 * @internal
 */
export function untrustedPaths<O>(
  def: { untrusted?: readonly string[] | ((data: O) => readonly string[]) },
  data: O,
): readonly string[] {
  return typeof def.untrusted === 'function' ? def.untrusted(data) : (def.untrusted ?? []);
}

/**
 * Identity function that fixes the generic parameters; keeps command files declarative.
 * @internal
 */
export function defineCommand<I extends z.ZodType, O>(def: CommandDef<I, O>): CommandDef<I, O> {
  if (def.path.length === 0) throw new Error('A command needs a non-empty path');
  for (const word of def.path) {
    if (!/^[a-z][a-z0-9-]*$/.test(word)) throw new Error(`Invalid command word "${word}"`);
  }
  if (def.effect === 'destructive' && def.idempotent) {
    throw new Error(`Command ${def.path.join(' ')} is destructive and cannot be marked idempotent`);
  }
  return def;
}

/**
 * Any command, whatever its input/output types. `any` is required: handler parameters are contravariant.
 * @internal
 */
// biome-ignore lint/suspicious/noExplicitAny: handler parameters are contravariant
export type AnyCommand = CommandDef<any, any>;
