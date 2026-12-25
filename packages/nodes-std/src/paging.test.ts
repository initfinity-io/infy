// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { describe, expect, it } from 'vitest';
import { http } from './nodes/io.js';
import { nextLink } from './nodes/paging.js';

type Reply = { status?: number; body: unknown; link?: string };
type Result = { [k: string]: unknown };
const HOST = 'https://api.test';

/** Runs `std.http` against a table of replies by path and query, and lists the addresses it asked for. */
const call = (replies: { [path: string]: Reply } | ((path: string) => Reply), config: object = {}) => {
  const urls: string[] = [];
  const ctx = {
    config: { url: `${HOST}/a`, ...config },
    fetch: async (u: string) => {
      const path = u.replace(HOST, '');
      urls.push(path);
      const r = typeof replies === 'function' ? replies(path) : replies[path];
      if (!r) throw new Error(`No reply for ${u}`);
      const status = r.status ?? 200;
      return {
        ok: status < 300,
        status,
        headers: r.link ? { Link: r.link } : {},
        text: async () => JSON.stringify(r.body),
      };
    },
  };
  return { urls, result: (http as unknown as { run(i: object, c: object): Promise<Result> }).run({}, ctx) };
};
const slug = async (c: { result: Promise<Result> }) =>
  c.result.then(
    () => 'no error',
    (e: { code?: string }) => e.code,
  );

describe('std.http paging', () => {
  it('sends one request and only the old outputs by default', async () => {
    const c = call({ '/a': { body: [1], link: '</a?page=2>; rel="next"' } });
    expect(await c.result).toEqual({ status: 200, body: '[1]', json: [1] });
    expect(await call({ '/a': { body: { rows: [1, 2] } } }, { items: 'rows' }).result).toMatchObject({
      items: [1, 2],
      pages: 1,
    });
  });

  it('follows Link headers, relative ones too', async () => {
    const c = call(
      {
        '/a': { body: [1, 2], link: `<${HOST}/a?p=9>; rel="last", <${HOST}/a?p=2>; rel="next"` },
        '/a?p=2': { body: [3], link: '</a?p=3>; rel=next' },
        '/a?p=3': { body: [4], link: '</a>; rel="first"' },
      },
      { paging: 'link' },
    );
    expect(await c.result).toEqual({ status: 200, body: '[4]', json: [4], items: [1, 2, 3, 4], pages: 3 });
  });

  it('follows a cursor or an address in the reply', async () => {
    const cursor = call(
      {
        '/a?size=2': { body: { data: { rows: [1] }, next: 'x&y' } },
        '/a?size=2&cursor=x%26y': { body: { data: { rows: [] }, next: 7 } },
        '/a?size=2&cursor=7': { body: { data: { rows: [2] }, next: null } },
      },
      { url: `${HOST}/a?size=2`, paging: 'next', items: 'data.rows', nextPath: 'next', nextParam: 'cursor' },
    );
    // An empty page in the middle is not the end: only a missing cursor is.
    expect(await cursor.result).toMatchObject({ items: [1, 2], pages: 3 });
    const address = call(
      { '/a': { body: { rows: [1], next: `${HOST}/b` } }, '/b': { body: { rows: [2] } } },
      { paging: 'next', items: 'rows', nextPath: 'next' },
    );
    expect(await address.result).toMatchObject({ items: [1, 2], pages: 2 });
  });

  it('counts page numbers up to an empty page', async () => {
    const c = call(
      { '/a?p=0': { body: [1] }, '/a?p=1': { body: [2] }, '/a?p=2': { body: [] } },
      { paging: 'page', pageParam: 'p', firstPage: 0 },
    );
    expect(await c.result).toMatchObject({ items: [1, 2], pages: 3 });
    expect((await call({ '/a?page=1': { body: [] } }, { paging: 'page' }).result).items).toEqual([]);
  });

  it('gives nothing when a later page fails', async () => {
    const link = '</a?p=2>; rel="next"';
    expect(
      await slug(call({ '/a': { body: [1], link }, '/a?p=2': { status: 500, body: '' } }, { paging: 'link' })),
    ).toBe('http-error');
    // An error object with status 200 is not an empty source.
    const bad = { body: { error: 'slow down' } };
    expect(await slug(call({ '/a': { body: [1], link }, '/a?p=2': bad }, { paging: 'link' }))).toBe('bad-page');
    expect(await slug(call({ '/a': bad }, { items: 'rows' }))).toBe('bad-page');
  });

  it('stops with an error at the page and row limits', async () => {
    const endless = (path: string) => ({ body: [path] });
    const c = call(endless, { paging: 'page', maxPages: 3 });
    expect(await slug(c)).toBe('too-many-pages');
    expect(c.urls).toHaveLength(3);
    const exact = { '/a': { body: [1], link: '</b>; rel="next"' }, '/b': { body: [2] } };
    expect(await call(exact, { paging: 'link', maxPages: 2 }).result).toMatchObject({ pages: 2 });
    const big = (path: string) => ({ body: Array.from({ length: 6000 }, (_, i) => `${path}${i}`) });
    expect(await slug(call(big, { paging: 'page' }))).toBe('too-many');
  });

  it('notices a loop', async () => {
    expect(await slug(call(() => ({ body: [1] }), { paging: 'page' }))).toBe('page-loop');
    expect(await slug(call(() => ({ body: [1], link: '</a>; rel="next"' }), { paging: 'link' }))).toBe('page-loop');
    const same = () => ({ body: { rows: [1], next: 'c' } });
    expect(await slug(call(same, { paging: 'next', items: 'rows', nextPath: 'next', nextParam: 'c' }))).toBe(
      'page-loop',
    );
  });

  it('never leaves the origin of the first address', async () => {
    for (const to of [
      'https://evil.test/a',
      'http://api.test/a',
      '//evil.test/a',
      'https://api.test:444/a',
      'http://[',
    ]) {
      const c = call({ '/a': { body: [1], link: `<${to}>; rel="next"` } }, { paging: 'link', auth: 'key' });
      expect(await slug(c), to).toBe('bad-url');
      expect(c.urls).toEqual(['/a']);
    }
  });

  it('refuses settings it cannot use', async () => {
    const ok = { '/a': { body: [] } };
    for (const config of [
      { paging: 'other' },
      { paging: 'next' },
      { paging: 'page', maxPages: 0 },
      { paging: 'page', maxPages: 1001 },
      { paging: 'page', firstPage: 1.5 },
      { paging: 'link', method: 'POST' },
      { paging: 'link', urlSecret: 'hook' },
    ])
      expect(await slug(call(ok, config)), JSON.stringify(config)).toBe('bad-config');
    expect(await slug(call(ok, { paging: 'link', url: 'nope' }))).toBe('bad-url');
    const flag = { '/a': { body: { rows: [], next: true } } };
    expect(await slug(call(flag, { paging: 'next', items: 'rows', nextPath: 'next' }))).toBe('bad-page');
  });
});

describe('nextLink', () => {
  it.each([
    ['<u>; rel="next"', 'u'],
    ['<u>;rel=next', 'u'],
    ['<u>; title="a, <b>; rel=x"; rel="prev next"', 'u'],
    ['<a,b>; rel="next"; title="t"', 'a,b'],
    ['<u>; rel="nextish"', undefined],
    ['<u>; rel=next-archive', undefined],
    ['<u>; rel="prev", <v>; REL="Next"', 'v'],
    ['', undefined],
  ])('%s', (value, want) => {
    expect(nextLink({ link: value })).toBe(want);
  });

  it('reads a very long header quickly', () => {
    const start = performance.now();
    expect(nextLink({ link: `<u>; rel="${'x '.repeat(100_000)}` })).toBeUndefined();
    expect(nextLink({ link: '<'.repeat(20_000) })).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
