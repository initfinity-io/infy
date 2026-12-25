// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { type FetchResponse, type Json, NodeError } from '@initfinity/node-api';
import { readPath } from './data.js';

/** How `std.http` finds the next page: not at all, a `Link` header, a value in the reply, or a page number. */
export const PAGING = ['none', 'link', 'next', 'page'] as const;
export const DEFAULT_MAX_PAGES = 100;
const MAX_PAGES = 1000;
/** The most rows one table call takes, so a full read can always be saved in one call. */
const MAX_ITEMS = 10_000;

export interface Page {
  status: number;
  body: string;
  json: Json;
  headers: FetchResponse['headers'];
}
type Config = { readonly [key: string]: unknown };

const text = (v: unknown, or = ''): string => (typeof v === 'string' && v.trim() ? v.trim() : or);

/** A whole-number setting, or its default when it is empty. */
function whole(value: unknown, name: string, or: number, min: number, max: number): number {
  if (value === undefined || value === null || value === '') return or;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new NodeError('bad-config', `${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

/** The `rel="next"` address of a `Link` header, or undefined. */
export function nextLink(headers: FetchResponse['headers']): string | undefined {
  const value = Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === 'link')?.[1];
  for (const m of (value ?? '').matchAll(/<([^>]*)>((?:"[^"]*"|[^",])*)/g))
    if (/;\s*rel\s*=\s*(?:"(?:[^"]*\s)?next(?:\s[^"]*)?"|next(?=\s*(?:;|$)))/i.test(m[2] ?? '')) return m[1];
  return undefined;
}

/** `to`, read against `from`. A reply must not send the request, and the credential on it, to another origin. */
function sameOrigin(to: string, from: string): string {
  let u: URL;
  try {
    u = new URL(to, from);
  } catch {
    throw new NodeError('bad-url', 'The address of the next page is not a valid URL.');
  }
  if (u.origin !== new URL(from).origin) throw new NodeError('bad-url', 'The next page is on another origin.');
  return u.href;
}

function withParam(url: string, name: string, value: string): string {
  const u = new URL(url);
  u.searchParams.set(name, value);
  return u.href;
}

function itemsOf(page: Page, path: string): Json[] {
  const list = path ? readPath(page.json, path) : page.json;
  if (!Array.isArray(list))
    throw new NodeError('bad-page', path ? `The reply has no list at ${path}.` : 'The reply is not a list.');
  return list as Json[];
}

/**
 * Reads every page of a list and joins the items. It gives all of them or fails: a list that is short without saying so
 * would make a table sync remove rows that still exist.
 */
export async function readPages(
  config: Config,
  first: string,
  get: (url: string) => Promise<Page>,
): Promise<{ last: Page; items: Json[]; pages: number }> {
  const paging = text(config.paging, 'none');
  if (!PAGING.some((p) => p === paging)) throw new NodeError('bad-config', `paging must be ${PAGING.join(', ')}.`);
  const path = text(config.items);
  const maxPages = whole(config.maxPages, 'maxPages', DEFAULT_MAX_PAGES, 1, MAX_PAGES);
  const nextPath = text(config.nextPath);
  const nextParam = text(config.nextParam);
  const pageParam = text(config.pageParam, 'page');
  const firstPage = whole(config.firstPage, 'firstPage', 1, 0, Number.MAX_SAFE_INTEGER - MAX_PAGES);
  if (paging === 'next' && !nextPath)
    throw new NodeError('bad-config', 'Paging by a value in the reply needs nextPath.');

  /** The address of the page after this one, or undefined at the end. */
  const after = (page: Page, count: number, pages: number): string | undefined => {
    if (paging === 'page') return count === 0 ? undefined : withParam(first, pageParam, String(firstPage + pages));
    if (paging === 'link') {
      const link = nextLink(page.headers);
      return link === undefined ? undefined : sameOrigin(link, url);
    }
    if (paging !== 'next') return undefined;
    const v = readPath(page.json, nextPath);
    if (v === undefined || v === null || v === '' || v === false) return undefined;
    if (typeof v !== 'string' && typeof v !== 'number')
      throw new NodeError('bad-page', `The value at ${nextPath} is not text or a number.`);
    return nextParam ? withParam(first, nextParam, String(v)) : sameOrigin(String(v), url);
  };

  let url = paging === 'page' ? withParam(first, pageParam, String(firstPage)) : first;
  const seen = new Set([url]);
  const items: Json[] = [];
  let before: string | undefined;
  for (let pages = 1; ; pages++) {
    const page = await get(url);
    const list = itemsOf(page, path);
    // A server that ignores the page number sends the same rows each time.
    if (paging === 'page' && list.length > 0 && page.body === before)
      throw new NodeError('page-loop', `The server sent the same page twice. Check that it reads ${pageParam}.`);
    before = page.body;
    for (const item of list) items.push(item);
    if (items.length > MAX_ITEMS) throw new NodeError('too-many', `The pages hold more than ${MAX_ITEMS} items.`);
    const next = after(page, list.length, pages);
    if (next === undefined) return { last: page, items, pages };
    if (seen.has(next)) throw new NodeError('page-loop', 'The next page is one that was already read.');
    if (pages >= maxPages)
      throw new NodeError('too-many-pages', `There are more than ${maxPages} pages. Raise maxPages or ask for less.`);
    seen.add(next);
    url = next;
  }
}
