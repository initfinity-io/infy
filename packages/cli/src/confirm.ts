// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { createInterface } from 'node:readline';

type Input = NodeJS.ReadableStream & { isTTY?: boolean };

/** Set to anything but nothing, `0`, or `false`, as CI services and most tools read it. */
const on = (v: string | undefined): boolean => v !== undefined && !/^(?:|0|false)$/i.test(v.trim());

/** True when someone is there to answer: a terminal on both ends, and nothing that says this is a script. */
export function canAsk(
  input: { isTTY?: boolean },
  output: { isTTY?: boolean },
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return Boolean(input.isTTY && output.isTTY) && !on(env.CI) && !on(env.INITFINITY_NON_INTERACTIVE);
}

/** Asks a yes or no question. Only `y` or `yes` is a yes; Enter, Ctrl-C, Ctrl-D, and anything else is a no. */
export function askYesNo(
  input: Input,
  output: NodeJS.WritableStream,
  question: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const rl = createInterface({ input, output });
    let answer = false;
    const stop = () => rl.close();
    rl.once('close', () => {
      signal?.removeEventListener('abort', stop);
      resolve(answer);
    });
    rl.once('SIGINT', stop);
    signal?.addEventListener('abort', stop, { once: true });
    rl.question(`${question} [y/N] `, (text) => {
      answer = /^y(es)?$/i.test(text.trim());
      rl.close();
    });
  });
}
