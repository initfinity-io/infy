import type { ErrorInfo, Json } from '../events/index.js';
import { hashJson } from '../plan/index.js';
import { SLUG_CODES } from '../scheduler/index.js';
export interface Live {
  abort: AbortController;
  inputs: { [port: string]: Json | Json[] | undefined };
  /** Cancel was requested; the result no longer counts. */
  canceling: boolean;
  settled: boolean;
  waiters: Array<() => void>;
  handlers: Array<{ kind: string; done: Promise<void>; logged: boolean }>;
  expire?: () => void;
}

export const err = (slug: string, message: string, code = SLUG_CODES[slug] ?? 'IF2001'): ErrorInfo => ({
  slug,
  code,
  message,
});

/** The prompt a person sees: credential handles and known secret values removed, with a hash of what remains. */
export function promptOf(kind: string, data: Json, secrets: readonly string[]): Json {
  const clean = (v: Json): Json => {
    if (typeof v === 'string')
      return secrets.reduce(
        (t, x) => (x ? t.split(x).join('[redacted]') : t),
        v.replace(/\$\{secret:[^}]*\}/g, '[redacted]'),
      );
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x as Json)]));
    return v;
  };
  const body = { kind, ...(clean(data) as { [k: string]: Json }) };
  return { ...body, promptHash: hashJson(body) };
}
