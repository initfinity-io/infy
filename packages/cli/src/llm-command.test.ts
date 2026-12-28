// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';
import * as hn from '@initfinity/host-node';
import { describe, expect, it } from 'vitest';
import { chooseAi, describeAi } from './ai-source.js';
import { createRegistry } from './commands/index.js';
import { commandProvider, promptText, splitCommand, windowsBatch } from './llm-command.js';
import { testContext } from './testing.js';

const dir = mkdtempSync(path.join(os.tmpdir(), 'infy-command-test-'));
let n = 0;
/** A command that runs this JavaScript, with the prompt in `input`. */
const script = (body: string): string => {
  const file = path.join(dir, `s${n++}.cjs`);
  writeFileSync(file, `const fs = require('fs');\nconst input = fs.readFileSync(0, 'utf8');\n${body}`);
  return `"${process.execPath}" "${file}"`;
};
const ask = (command: string, env: Record<string, string> = {}, signal?: AbortSignal) =>
  commandProvider(command, env).provider.complete({
    model: '',
    messages: [
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'héllo' },
    ],
    ...(signal ? { signal } : {}),
  });
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 25));
};
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('INFY_LLM_COMMAND', () => {
  it('sends the prompt on stdin and returns stdout, without colors', async () => {
    const r = await ask(script(`process.stdout.write('\\x1b[31mgot ' + input + '\\x1b[0m');`));
    expect(r.text).toBe('got SYS\n\n## Your task\n\nhéllo\n');
  });

  it('runs in an empty folder that is removed, without our own tokens', async () => {
    const command = script(
      `process.stdout.write(JSON.stringify({ cwd: process.cwd(), files: fs.readdirSync('.'), env: process.env }));`,
    );
    const r = await ask(command, { MINE: 'yes', PWD: '/project', INITFINITY_TOKEN: 't', INFY_CRED_X: 's' });
    const seen = JSON.parse(r.text);
    expect(seen.files).toEqual([]);
    expect(seen.env.MINE).toBe('yes');
    expect(Object.keys(seen.env).filter((k) => /^(INFY|INITFINITY)_/.test(k))).toEqual([]);
    expect(seen.env.PWD).not.toBe('/project');
    expect(existsSync(seen.cwd)).toBe(false);
  });

  it('reports a failure with the exit code and the end of stderr', async () => {
    const e = await ask(script(`console.error('x'.repeat(5000) + ' not signed in'); process.exit(7);`)).catch((x) => x);
    expect([e.code, e.message.length < 700]).toEqual(['AI_REPLY', true]);
    expect(e.message).toMatch(/ended with 7\..* not signed in$/);
    await expect(ask(script(''))).rejects.toThrow(/without printing/);
    await expect(ask('infy-no-such-program')).rejects.toMatchObject({ code: 'USAGE_INVALID_VALUE' });
  });

  it('stops one that prints without end', async () => {
    await expect(ask(script(`setInterval(() => process.stdout.write('x'.repeat(60000)), 1);`))).rejects.toThrow(
      /far more than a flow/,
    );
  });

  it.skipIf(process.platform === 'win32')(
    'stops it, and what it started, when interrupted',
    async () => {
      const pids = path.join(dir, 'pids');
      const command = script(
        `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
       fs.writeFileSync(${JSON.stringify(pids)}, process.pid + ' ' + c.pid);
       setInterval(() => {}, 1000);`,
      );
      const stop = new AbortController();
      const said = ask(command, {}, stop.signal).catch((e) => e);
      await until(() => existsSync(pids) && readFileSync(pids, 'utf8').includes(' '));
      const [a = 0, b = 0] = readFileSync(pids, 'utf8').split(' ').map(Number);
      expect([alive(a), alive(b)]).toEqual([true, true]);
      stop.abort();
      expect(await said).toBeInstanceOf(Error);
      await until(() => !alive(a) && !alive(b));
      expect([alive(a), alive(b)]).toEqual([false, false]);
    },
    20_000,
  );

  it('finds the Windows batch file a name stands for, unless an .exe comes first on the PATH', () => {
    const files = new Set(['C:\\npm\\ask.cmd', 'C:\\bin\\tool.exe', 'C:\\npm\\tool.cmd', 'D:\\x\\run.bat']);
    const has = (f: string) => files.has(f);
    const env = { Path: 'C:\\bin; "C:\\npm" ;' };
    expect(windowsBatch('ask', env, has)).toBe('C:\\npm\\ask.cmd');
    expect(windowsBatch('tool', env, has)).toBeUndefined();
    expect(windowsBatch('D:\\x\\run', env, has)).toBe('D:\\x\\run.bat');
    expect(windowsBatch('helper.cmd', env, has)).toBe('helper.cmd');
    expect(windowsBatch('ask.exe', env, has)).toBeUndefined();
    expect(windowsBatch('missing', env, has)).toBeUndefined();
  });

  it('splits quotes like a shell and expands nothing', () => {
    expect(splitCommand(`a --x "b c" 'd "e"' "" f\\ g $HOME | h`, false)).toEqual([
      ...['a', '--x', 'b c', 'd "e"', '', 'f g', '$HOME', '|', 'h'],
    ]);
    expect(splitCommand('"C:\\Program Files\\t.exe" C:\\x', true)).toEqual(['C:\\Program Files\\t.exe', 'C:\\x']);
    expect(() => splitCommand('a "b')).toThrow(/quote/);
  });

  it('marks who said what in a repair', () => {
    const text = promptText([
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'one' },
      { role: 'assistant', content: 'two' },
      { role: 'user', content: 'three' },
    ]);
    expect(text).toMatch(/^SYS[\s\S]*### The user\none[\s\S]*### Your earlier reply\ntwo[\s\S]*### The user\nthree\n$/);
  });

  it('comes first, shows only the program name, and refuses to combine or to depend on the folder', async () => {
    const pick = (env: Record<string, string>, model?: string) =>
      chooseAi(Object.assign(testContext({}), { env }), hn, model ? { model } : {});
    const ai = await pick({ INFY_LLM_COMMAND: '/opt/bin/ask --key abc123', OPENAI_API_KEY: 'k' });
    expect(describeAi(ai)).toBe('Using INFY_LLM_COMMAND (ask)');
    await expect(pick({ INFY_LLM_COMMAND: 'ask', INFY_LLM_MODEL: 'm' })).rejects.toThrow(/INFY_LLM_MODEL/);
    await expect(pick({ INFY_LLM_COMMAND: 'ask' }, 'm')).rejects.toThrow(/--model/);
    await expect(pick({ INFY_LLM_COMMAND: './ask' })).rejects.toThrow(/full path/);
  });

  it('writes a flow end to end, repairing through the same command', async () => {
    const flow = (type: string) => `<fdl>\n#fdl 1\nflow "One"\na(${type}) value=1\n</fdl>`;
    const command = script(
      `process.stdout.write(input.includes('Your earlier reply') ? ${JSON.stringify(flow('std.const'))} : ${JSON.stringify(flow('std.nope'))});`,
    );
    const ctx = Object.assign(testContext({}), { env: { INFY_LLM_COMMAND: command } });
    const r = await createRegistry().run(['gen', 'm.fdl', '--prompt', 'one'], ctx);
    expect((r.envelope as { data?: unknown }).data).toMatchObject({ status: 'written', repairs: 1 });
  });
});
