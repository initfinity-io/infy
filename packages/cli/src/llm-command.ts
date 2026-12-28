// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { CliError } from './errors.js';
import type { Provider } from './local-host.js';
import { msg } from './run-messages.js';

type Env = Readonly<Record<string, string | undefined>>;
type Messages = Parameters<Provider['complete']>[0]['messages'];

/** Far above any flow, so only a runaway command reaches it. */
export const MAX_REPLY_CHARS = 1_000_000;
const STDERR_SHOWN = 500;
const KILL_AFTER_MS = 2_000;

/**
 * Splits a command into arguments the way a shell quotes them, and does nothing else a shell does: no variables, pipes, or
 * globs. On Windows a backslash is part of a path, not an escape.
 */
export function splitCommand(text: string, windows = process.platform === 'win32'): string[] {
  const out: string[] = [];
  let current: string | undefined;
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    const next = text.charAt(i + 1);
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\\' && quote === '"' && (next === '"' || (next === '\\' && !windows)))
        current += text.charAt(++i);
      else current += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      current ??= '';
    } else if (/\s/.test(c)) {
      if (current !== undefined) out.push(current);
      current = undefined;
    } else if (c === '\\' && !windows && next) current = (current ?? '') + text.charAt(++i);
    else current = (current ?? '') + c;
  }
  if (quote) throw new CliError('USAGE_INVALID_VALUE', msg('ai.command.quote'));
  if (current !== undefined) out.push(current);
  return out;
}

/**
 * On Windows, the batch file a program name stands for when there is no .exe or .com for it. Tools installed with npm are
 * such files, and Windows starts them only through a shell, which this never uses.
 */
export function windowsBatch(
  program: string,
  env: Env,
  exists: (file: string) => boolean = existsSync,
): string | undefined {
  const p = path.win32;
  const ext = p.extname(program).toLowerCase();
  if (ext === '.cmd' || ext === '.bat') return program;
  if (ext) return undefined;
  const dirs = p.isAbsolute(program)
    ? ['']
    : (env.Path ?? env.PATH ?? '')
        .split(';')
        .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
        .filter(Boolean);
  for (const dir of dirs) {
    const at = (x: string) => (dir ? p.join(dir, program + x) : program + x);
    if (['.exe', '.com'].some((x) => exists(at(x)))) return undefined;
    const batch = ['.cmd', '.bat'].map(at).find((f) => exists(f));
    if (batch) return batch;
  }
  return undefined;
}

/** The conversation as one text, because a command takes a single input. */
export function promptText(messages: Messages): string {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content);
  const turns = messages.filter((m) => m.role !== 'system');
  if (turns.length === 1) return `${[...system, '## Your task', turns[0]?.content].join('\n\n')}\n`;
  const said = turns.map((m) => `### ${m.role === 'assistant' ? 'Your earlier reply' : 'The user'}\n${m.content}`);
  return `${[...system, '## The conversation so far. Answer its last message.', ...said].join('\n\n')}\n`;
}

/** What the command inherits: everything but this program's own tokens and credentials, which it has no use for. */
function childEnv(env: Env, cwd: string): NodeJS.ProcessEnv {
  const kept = Object.entries(env).filter(([k]) => !/^(?:INFY|INITFINITY)_/i.test(k) && k !== 'PWD' && k !== 'OLDPWD');
  return { ...Object.fromEntries(kept), PWD: cwd };
}

const clean = (s: string): string =>
  // Colors first, whole, so no `[31m` is left behind.
  s.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, 'g'), '');

/**
 * A command on this machine as a model: the prompt goes to its stdin and its stdout is the reply. It runs without a shell, in
 * an empty temporary folder, so a tool that reads settings from its folder finds none from the project.
 */
export function commandProvider(command: string, env: Env): { provider: Provider; name: string } {
  const [program, ...args] = splitCommand(command);
  if (!program) throw new CliError('USAGE_INVALID_VALUE', msg('ai.command.empty'));
  // A relative path would name a file of whatever project the user happens to be in.
  if (/[\\/]/.test(program) && !path.isAbsolute(program))
    throw new CliError('USAGE_INVALID_VALUE', msg('ai.command.relative', { program }));
  const name = path.basename(program);
  const batch = process.platform === 'win32' ? windowsBatch(program, env) : undefined;
  if (batch)
    throw new CliError('USAGE_INVALID_VALUE', msg('ai.command.batch', { name, file: batch }), {
      hint: msg('ai.command.batchHint'),
    });

  const complete: Provider['complete'] = async ({ messages, signal }) => {
    const cwd = await mkdtemp(path.join(tmpdir(), 'infy-ai-'));
    try {
      const text = clean(await run(program, args, name, promptText(messages), cwd, childEnv(env, cwd), signal));
      if (!text.trim()) throw new CliError('AI_REPLY', msg('ai.command.silent', { name }));
      return { text };
    } finally {
      await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
    }
  };
  return { provider: { complete }, name };
}

function run(
  program: string,
  args: string[],
  name: string,
  input: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal?: AbortSignal,
): Promise<string> {
  const group = process.platform !== 'win32';
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('aborted'));
    // Its own process group, so stopping it also stops what it started, and it cannot take over the terminal.
    const child = spawn(program, args, { cwd, env, stdio: 'pipe', detached: group, windowsHide: true });
    const out = new StringDecoder('utf8');
    const err = new StringDecoder('utf8');
    let stdout = '';
    let stderr = '';
    let failure: Error | undefined;
    let force: NodeJS.Timeout | undefined;

    const kill = (sig: NodeJS.Signals) => {
      if (child.pid === undefined) return;
      try {
        if (group) process.kill(-child.pid, sig);
        else child.kill(sig);
      } catch {
        // Already gone.
      }
    };
    const stop = (why: Error) => {
      if (failure) return;
      failure = why;
      kill('SIGTERM');
      force = setTimeout(() => kill('SIGKILL'), KILL_AFTER_MS);
    };
    const onAbort = () => stop(new Error('aborted'));
    const onExit = () => kill('SIGKILL');
    signal?.addEventListener('abort', onAbort, { once: true });
    process.once('exit', onExit);
    const settle = () => {
      clearTimeout(force);
      signal?.removeEventListener('abort', onAbort);
      process.off('exit', onExit);
    };

    child.stdout.on('data', (d: Buffer) => {
      if (failure) return;
      stdout += out.write(d);
      if (stdout.length > MAX_REPLY_CHARS) stop(new CliError('AI_REPLY', msg('ai.command.long', { name })));
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr = (stderr + err.write(d)).slice(-STDERR_SHOWN * 4);
    });
    // A command that ends without reading its input closes the pipe; its exit code says what happened.
    child.stdin.on('error', () => undefined);
    child.once('error', (e: NodeJS.ErrnoException) => {
      settle();
      reject(
        new CliError(
          'USAGE_INVALID_VALUE',
          msg(e.code === 'ENOENT' ? 'ai.command.missing' : 'ai.command.noStart', { name, reason: e.code ?? e.message }),
          { hint: msg('ai.command.startHint'), cause: e },
        ),
      );
    });
    child.once('close', (code, sig) => {
      settle();
      if (failure) return reject(failure);
      if (code === 0) return resolve(stdout + out.end());
      const said = clean(stderr)
        .replace(/\p{Cc}+/gu, ' ')
        .trim()
        .slice(-STDERR_SHOWN);
      reject(
        new CliError(
          'AI_REPLY',
          `${msg('ai.command.failed', { name, code: sig ?? code ?? '?' })}${said ? ` ${said}` : ''}`,
          { hint: msg('ai.command.failedHint') },
        ),
      );
    });
    child.stdin.end(input);
  });
}
