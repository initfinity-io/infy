// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, NodeError, port } from '@initfinity/node-api';
import { keyText } from './crypto.js';

const ALGS = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' } as const;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32, as authenticator apps show a secret: case and spaces do not matter, padding is optional. */
export function base32Decode(text: string): Uint8Array<ArrayBuffer> {
  const clean = text.replace(/[\s=-]/g, '').toUpperCase();
  if (clean.length === 0) throw new NodeError('bad-secret', 'The secret is empty.');
  const out: number[] = [];
  let bits = 0,
    acc = 0;
  for (const ch of clean) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new NodeError('bad-secret', 'The secret is not valid base32 (letters A to Z and digits 2 to 7).');
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

function settings(config: { [k: string]: unknown }): { alg: string; digits: number; period: number } {
  const alg = ALGS[String(config.algorithm ?? 'SHA1').toUpperCase() as keyof typeof ALGS];
  if (!alg) throw new NodeError('bad-algorithm', `Unknown algorithm ${String(config.algorithm)}.`);
  const digits = Number(config.digits ?? 6),
    period = Number(config.period ?? 30);
  if (!Number.isInteger(digits) || digits < 6 || digits > 8)
    throw new NodeError('bad-digits', 'Digits must be 6, 7, or 8.');
  if (!Number.isInteger(period) || period < 1 || period > 3600)
    throw new NodeError('bad-period', 'The period must be 1 to 3600 seconds.');
  return { alg, digits, period };
}

/** The code for one time step (RFC 6238 over RFC 4226). */
async function codeAt(secret: Uint8Array<ArrayBuffer>, alg: string, digits: number, step: number): Promise<string> {
  const counter = new ArrayBuffer(8);
  new DataView(counter).setBigUint64(0, BigInt(step));
  const key = await globalThis.crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: alg }, false, ['sign']);
  const mac = new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, counter));
  const at = (mac[mac.length - 1] as number) & 0xf;
  const bin =
    (((mac[at] as number) & 0x7f) << 24) |
    ((mac[at + 1] as number) << 16) |
    ((mac[at + 2] as number) << 8) |
    (mac[at + 3] as number);
  return String(bin % 10 ** digits).padStart(digits, '0');
}

const secretOf = async (ctx: Parameters<typeof keyText>[0], wired: unknown) => base32Decode(await keyText(ctx, wired));

const COMMON = {
  key: field.credential({ optional: true }),
  algorithm: field.select(['SHA1', 'SHA256', 'SHA512'], 'SHA1'),
  digits: field.number({ default: 6 }),
  period: field.number({ default: 30 }),
};

/**
 * A time-based one-time code (TOTP, RFC 6238), as an authenticator app shows it. The secret is a base32 credential (or a
 * wired `secret`). `time` (milliseconds) is optional; without it the run's clock is used, so a replay sees the same code.
 * `remaining` is the seconds until the code changes.
 */
export const totpGenerate = defineNode({
  type: 'totp.generate',
  version: 1,
  needs: ['secrets:raw'],
  inputs: { secret: port.string({ optional: true }), time: port.number({ optional: true }) },
  outputs: { code: port.string(), remaining: port.number() },
  config: COMMON,
  run: async ({ secret, time }, ctx) => {
    const { alg, digits, period } = settings(ctx.config);
    const ms = typeof time === 'number' ? time : await ctx.now();
    const step = Math.floor(ms / 1000 / period);
    return {
      code: await codeAt(await secretOf(ctx, secret), alg, digits, step),
      remaining: period - (Math.floor(ms / 1000) % period),
    };
  },
});

/** Checks a one-time code against the secret, allowing `window` steps either side for clock drift (0 to 5, default 1). */
export const totpVerify = defineNode({
  type: 'totp.verify',
  version: 1,
  needs: ['secrets:raw'],
  inputs: { code: port.string(), secret: port.string({ optional: true }), time: port.number({ optional: true }) },
  outputs: { valid: port.boolean() },
  config: { ...COMMON, window: field.number({ default: 1 }) },
  run: async ({ code, secret, time }, ctx) => {
    const { alg, digits, period } = settings(ctx.config);
    const window = Number(ctx.config.window ?? 1);
    if (!Number.isInteger(window) || window < 0 || window > 5)
      throw new NodeError('bad-window', 'The window must be 0 to 5 steps.');
    const given = String(code ?? '').trim();
    const key = await secretOf(ctx, secret);
    const ms = typeof time === 'number' ? time : await ctx.now();
    const step = Math.floor(ms / 1000 / period);
    let valid = false;
    for (let d = -window; d <= window; d++) {
      if (step + d < 0) continue;
      const want = await codeAt(key, alg, digits, step + d);
      // Every step is compared, so the time taken does not say which one matched.
      let diff = want.length ^ given.length;
      for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ (given.charCodeAt(i) || 0);
      if (diff === 0) valid = true;
    }
    return { valid };
  },
});
