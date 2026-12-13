// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { CredentialScheme, Json } from '@initfinity/node-api';
import { CapError } from '@initfinity/runtime';
import { bytesToBase64 } from './bytes.js';
/** Fetch bodies over this many bytes are recorded as blobs instead of inline. */
export const FETCH_INLINE_BYTES = 65_536;

/** Puts a credential value on a request per its scheme; the default is a bearer token. */
export function place(
  scheme: CredentialScheme | undefined,
  value: string,
  url: string,
): { headers: { [k: string]: string }; url: string } {
  switch (scheme?.type ?? 'bearer') {
    case 'basic':
      return { headers: { authorization: `Basic ${bytesToBase64(new TextEncoder().encode(value))}` }, url };
    case 'header':
      return { headers: { [(scheme as { name: string }).name.toLowerCase()]: value }, url };
    case 'url': {
      let u: URL;
      try {
        u = new URL(value);
      } catch {
        throw new CapError('credential-unavailable', 'The credential is not a valid URL.');
      }
      if (u.protocol !== 'https:' && u.protocol !== 'http:')
        throw new CapError('credential-unavailable', 'The credential is not an http or https URL.');
      return { headers: {}, url: u.toString() };
    }
    case 'query': {
      const u = new URL(url);
      u.searchParams.set((scheme as { name: string }).name, value);
      return { headers: {}, url: u.toString() };
    }
    default:
      return { headers: { authorization: `Bearer ${value}` }, url };
  }
}

/** A request body as text: a string as given, bytes as UTF-8, anything else as JSON (with a content type when none is set). */
export function encodeBody(body: string | Uint8Array | Json, headers: { [k: string]: string }): string {
  if (typeof body === 'string') return body;
  if (body instanceof Uint8Array) return new TextDecoder().decode(body);
  if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type'))
    headers['content-type'] = 'application/json';
  return JSON.stringify(body);
}
