// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import type { CommandContext } from './define.js';
import type { Envelope, Registry } from './registry.js';

/**
 * Splits a command line the way a POSIX shell would for simple cases (quotes and backslash escapes).
 * @internal
 */
export function tokenize(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let has = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < line.length) cur += line.charAt(++i);
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (ch === '\\' && i + 1 < line.length) {
      cur += line[++i];
      has = true;
    } else if (/\s/.test(ch)) {
      if (cur !== '' || has) out.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
    }
  }
  if (quote) throw new Error(`Unterminated quote in example: ${line}`);
  if (cur !== '' || has) out.push(cur);
  return out;
}

/**
 * The result of running one command example: the command, the command line, and the envelope it produced.
 * @internal
 */
export interface ExampleResult {
  command: string;
  cmd: string;
  envelope: Envelope;
}

/**
 * Runs every `examples` entry of every command. Docs, `cli search` results and golden tests share this
 * one source, so an example that stops working fails CI instead of rotting.
 * @internal
 */
export async function runExamples(registry: Registry, makeCtx: () => CommandContext): Promise<ExampleResult[]> {
  const results: ExampleResult[] = [];
  for (const command of registry.list()) {
    for (const example of command.examples) {
      const tokens = tokenize(example.cmd);
      if (tokens[0] !== 'initfinity' && tokens[0] !== 'infy') {
        throw new Error(`Example for "${command.path.join(' ')}" must start with initfinity: ${example.cmd}`);
      }
      const { envelope } = await registry.run(tokens.slice(1), makeCtx());
      results.push({ command: command.path.join(' '), cmd: example.cmd, envelope });
    }
  }
  return results;
}
