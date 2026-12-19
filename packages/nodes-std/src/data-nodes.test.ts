// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { createNodeHost, runFlow } from '@initfinity/host-node';
import { compile, type Permissions } from '@initfinity/runtime';
import { describe, expect, it } from 'vitest';
import { stdImpls, stdRegistry } from './index.js';
import { buildXml, parseXml } from './nodes/xml.js';

const perms: Permissions = { net: {}, fs: false, env: false, exec: false, code: true, secrets: true, caps: [] };
const run = async (nodes: object[], edges: object[]) => {
  const f = {
    format: 'initfinity.flow/1',
    id: 'f',
    name: 'f',
    nodes: nodes.map((n) => ({ version: 1, config: {}, ...n })),
    edges,
  };
  const nh = createNodeHost({ nodes: stdImpls(), permissions: perms });
  const c = compile(f, stdRegistry(), nh.info);
  expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const r = await (await runFlow(c.plan!, nh)).done;
  nh.dispose();
  return r;
};
const C = (id: string, value: unknown) => ({ id, type: 'std.const', config: { value } });
const out = (r: { state: { outputs: { [k: string]: unknown } } }, k: string) => r.state.outputs[k];

const b32 = (bytes: string): string => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of bytes) bits += ch.charCodeAt(0).toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map((g) => A[Number.parseInt(g.padEnd(5, '0'), 2)]).join('');
};

describe('std.totp', () => {
  // RFC 6238 appendix B: the same time (59 s) with each algorithm's own secret, 8 digits.
  const vectors: [string, string, string][] = [
    ['SHA1', '12345678901234567890', '94287082'],
    ['SHA256', '12345678901234567890123456789012', '46119246'],
    ['SHA512', '1234567890123456789012345678901234567890123456789012345678901234', '90693936'],
  ];
  for (const [algorithm, secret, expected] of vectors) {
    it(`matches the RFC 6238 vector for ${algorithm}`, async () => {
      const r = await run(
        [C('s', b32(secret)), C('t', 59_000), { id: 'g', type: 'std.totp.generate', config: { algorithm, digits: 8 } }],
        [
          { from: 's.out', to: 'g.secret' },
          { from: 't.out', to: 'g.time' },
        ],
      );
      expect(r.status).toBe('succeeded');
      expect(out(r, 'g.code')).toBe(expected);
      expect(out(r, 'g.remaining')).toBe(1);
    });
  }
  it('verifies a code within the window and refuses one outside it', async () => {
    const secret = b32('12345678901234567890');
    const check = async (code: string, time: number, window?: number) =>
      out(
        await run(
          [
            C('s', secret),
            C('c', code),
            C('t', time),
            { id: 'v', type: 'std.totp.verify', config: { window: window ?? 1 } },
          ],
          [
            { from: 's.out', to: 'v.secret' },
            { from: 'c.out', to: 'v.code' },
            { from: 't.out', to: 'v.time' },
          ],
        ),
        'v.valid',
      );
    // 287082 is the code for t=59 (step 1); one step later is still accepted, three steps later is not.
    expect(await check('287082', 59_000)).toBe(true);
    expect(await check('287082', 89_000)).toBe(true);
    expect(await check('287082', 149_000)).toBe(false);
    expect(await check('287082', 89_000, 0)).toBe(false);
    expect(await check('000000', 59_000)).toBe(false);
  });
  it('refuses a secret that is not base32', async () => {
    const r = await run(
      [C('s', 'not base32!'), C('t', 0), { id: 'g', type: 'std.totp.generate' }],
      [
        { from: 's.out', to: 'g.secret' },
        { from: 't.out', to: 'g.time' },
      ],
    );
    expect(r.error?.slug).toBe('bad-secret');
  });
});

describe('xml', () => {
  it('parses attributes, repeated children, text, and CDATA', () => {
    const x =
      '<?xml version="1.0"?><!-- c --><shop id="7"><item sku="a">Pen</item><item sku="b">Ink &amp; paper</item><note><![CDATA[a < b]]></note><empty/></shop>';
    expect(parseXml(x)).toEqual({
      shop: {
        '@id': '7',
        item: [
          { '@sku': 'a', '#text': 'Pen' },
          { '@sku': 'b', '#text': 'Ink & paper' },
        ],
        note: 'a < b',
        empty: '',
      },
    });
  });
  it('can leave attributes out', () => {
    expect(parseXml('<a x="1"><b>t</b></a>', { attributes: false })).toEqual({ a: { b: 't' } });
  });
  it('refuses a DOCTYPE and entities it does not know, and malformed documents', () => {
    expect(() => parseXml('<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>')).toThrow(/document type/);
    expect(() => parseXml('<a>&x;</a>')).toThrow(/not defined/);
    expect(() => parseXml('<a><b></a>')).toThrow(/Expected <\/b>/);
    expect(() => parseXml('<a/><b/>')).toThrow(/after the root/);
    expect(() => parseXml('<a x=1/>')).toThrow(/quoted/);
    expect(() => parseXml('<a>&#0;</a>')).toThrow(/not valid/);
    expect(() => parseXml('<__proto__/>')).toThrow(/not allowed/);
  });
  it('stops at a depth and size limit', () => {
    expect(() => parseXml('<a>'.repeat(70) + '</a>'.repeat(70))).toThrow(/nested/);
    expect(() => parseXml(`<a>${'x'.repeat(1_000_001)}</a>`)).toThrow(/longer/);
  });
  it('builds the same shape it parses, and escapes text and attributes', () => {
    const value = { shop: { '@id': '7"', item: [{ '@sku': 'a', '#text': 'Pen & ink' }, 'Two'], empty: null } };
    const xml = buildXml(value, {});
    expect(xml).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><shop id="7&quot;"><item sku="a">Pen &amp; ink</item><item>Two</item><empty></empty></shop>',
    );
    expect(parseXml(xml)).toEqual({
      shop: { '@id': '7"', item: [{ '@sku': 'a', '#text': 'Pen & ink' }, 'Two'], empty: '' },
    });
  });
  it('wraps an object with several keys in the root name, and pretty prints', () => {
    expect(buildXml({ a: 1, b: [2, 3] }, { root: 'r', declaration: false, pretty: true })).toBe(
      '<r>\n  <a>1</a>\n  <b>2</b>\n  <b>3</b>\n</r>',
    );
  });
  it('refuses a bad name or a control character instead of writing broken XML', () => {
    expect(() => buildXml({ 'a b': 1 }, {})).toThrow(/element name/);
    expect(() => buildXml({ a: 'x\u0001' }, {})).toThrow(/cannot hold/);
    expect(() => buildXml({ a: { '@x': { y: 1 } } }, {})).toThrow(/must be text/);
  });
  it('runs as nodes', async () => {
    const r = await run(
      [
        C('x', '<p n="1"><q>hi</q></p>'),
        { id: 'p', type: 'std.xml.parse' },
        { id: 'b', type: 'std.xml.build', config: { declaration: false } },
      ],
      [
        { from: 'x.out', to: 'p.in' },
        { from: 'p.out', to: 'b.in' },
      ],
    );
    expect(out(r, 'p.out')).toEqual({ p: { '@n': '1', q: 'hi' } });
    expect(out(r, 'b.out')).toBe('<p n="1"><q>hi</q></p>');
  });
});

describe('std.dataset.compare', () => {
  const cmp = (a: unknown, b: unknown, config: object = {}) =>
    run(
      [C('a', a), C('b', b), { id: 'c', type: 'std.dataset.compare', config }],
      [
        { from: 'a.out', to: 'c.a' },
        { from: 'b.out', to: 'c.b' },
      ],
    );
  const A = [
    { id: 1, n: 'ann', age: 30 },
    { id: 2, n: 'bo', age: 40 },
    { id: 3, n: 'cy', age: 50 },
  ];
  const B = [
    { age: 30, n: 'ann', id: 1 },
    { id: 2, n: 'bob', age: 40 },
    { id: 4, n: 'di', age: 20 },
  ];
  it('sorts items into only A, only B, the same, and different', async () => {
    const r = await cmp(A, B);
    expect(r.error).toBeUndefined();
    expect(r.status).toBe('succeeded');
    expect(out(r, 'c.onlyA')).toEqual([A[2]]);
    expect(out(r, 'c.onlyB')).toEqual([B[2]]);
    expect(out(r, 'c.same')).toEqual([A[0]]);
    expect(out(r, 'c.different')).toEqual([{ key: 2, a: A[1], b: B[1], fields: ['n'] }]);
  });
  it('can use another key for the second list, and ignore fields', async () => {
    const r = await cmp(
      A,
      B.map((x) => ({ ...x, uid: x.id })),
      { keyB: 'uid', ignore: ['n', 'uid'] },
    );
    expect(out(r, 'c.same')).toEqual([A[0], A[1]]);
    expect(out(r, 'c.different')).toEqual([]);
  });
  it('notices a field present on one side only', async () => {
    const r = await cmp([{ id: 1, a: 1 }], [{ id: 1, a: 1, extra: 0 }]);
    expect(out(r, 'c.different')).toMatchObject([{ fields: ['extra'] }]);
  });
  it('fails on a missing or repeated key', async () => {
    expect((await cmp([{ n: 1 }], [])).error?.slug).toBe('missing-key');
    expect((await cmp([{ id: 1 }, { id: 1 }], [])).error?.slug).toBe('duplicate-key');
  });
});
