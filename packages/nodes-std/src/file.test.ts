// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { createNodeHost, runFlow } from '@initfinity/host-node';
import { compile, type Permissions } from '@initfinity/runtime';
import { describe, expect, it } from 'vitest';
import { stdImpls, stdRegistry } from './index.js';
import { readCsv, writeCsv } from './nodes/file.js';
import { fileConvert, fileExtract } from './nodes/index.js';

type Run = (inputs: object, config: object) => Promise<{ [k: string]: unknown }>;
const exec =
  (def: unknown): Run =>
  async (inputs, config) =>
    (await (def as { run: (i: object, c: object) => unknown }).run(inputs, { config } as never)) as {
      [k: string]: unknown;
    };
const convert = exec(fileConvert);
const extract = exec(fileExtract);
const fails = async (p: Promise<unknown>, code: string) => expect(p).rejects.toMatchObject({ code });

describe('csv', () => {
  it('round-trips quotes, delimiters, and line breaks', () => {
    const rows = [
      { a: 'x,y', b: 'say "hi"', c: 'two\nlines' },
      { a: '1', b: '', c: 'z' },
    ];
    expect(readCsv(writeCsv(rows, ','), ',')).toEqual([
      ['a', 'b', 'c'],
      ['x,y', 'say "hi"', 'two\nlines'],
      ['1', '', 'z'],
    ]);
  });
  it('takes any delimiter, CRLF, and a byte order mark', () => {
    expect(readCsv('﻿a;b\r\n1;2\r\n', ';')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
  it('refuses a quote that never closes', () => {
    expect(() => readCsv('a,"b', ',')).toThrow(/never closed/);
  });
  it('defuses formulas only when asked', () => {
    expect(writeCsv([{ a: '=1+1' }], ',')).toBe('a\r\n=1+1\r\n');
    expect(writeCsv([{ a: '=1+1' }], ',', { safe: true })).toBe("a\r\n'=1+1\r\n");
  });
});

describe('std.file.convert and std.file.extract', () => {
  it('makes a CSV file and reads it back', async () => {
    const rows = [
      { id: 1, name: 'A, B' },
      { id: 2, name: 'C' },
    ];
    const { file } = (await convert({ in: rows }, { format: 'csv', name: 'people' })) as {
      file: { name: string; mime: string; size: number };
    };
    expect(file).toMatchObject({ name: 'people.csv', mime: 'text/csv' });
    const back = await extract({ in: file }, { format: 'csv' });
    expect(back.out).toEqual([
      { id: '1', name: 'A, B' },
      { id: '2', name: 'C' },
    ]);
    expect(back.count).toBe(2);
  });
  it('round-trips JSON and NDJSON', async () => {
    const rows = [{ a: 1 }, { a: [2, 3] }];
    for (const format of ['json', 'ndjson']) {
      const { file } = await convert({ in: rows }, { format });
      expect((await extract({ in: file }, { format })).out).toEqual(rows);
    }
  });
  it('keeps non-ASCII text intact and accepts plain base64', async () => {
    const { file } = (await convert({ in: 'héllo ✓' }, { format: 'text', name: 'a.txt' })) as {
      file: { name: string; base64: string };
    };
    expect(file.name).toBe('a.txt');
    expect((await extract({ in: file.base64 }, { format: 'text' })).out).toBe('héllo ✓');
  });
  it('reads without a header row', async () => {
    const { file } = await convert(
      {
        in: [
          ['a', 'b'],
          ['c', 'd'],
        ],
      },
      { format: 'csv' },
    );
    expect((await extract({ in: file }, { format: 'csv', header: false })).out).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });
  it('cleans the name of path separators', async () => {
    const { file } = (await convert({ in: 'x' }, { format: 'text', name: '../a/b' })) as { file: { name: string } };
    expect(file.name).toBe('.._a_b.txt');
  });
  it('reports bad input with a code', async () => {
    await fails(extract({ in: 42 }, { format: 'csv' }), 'not-a-file');
    await fails(extract({ in: '!!!' }, { format: 'csv' }), 'bad-encoding');
    await fails(extract({ in: btoa('{oops') }, { format: 'json' }), 'bad-json');
    await fails(extract({ in: btoa('\xff\xfe') }, { format: 'text' }), 'not-text');
    await fails(convert({ in: { a: 1 } }, { format: 'text' }), 'not-text');
    await fails(convert({ in: [] }, { format: 'csv', delimiter: '"' }), 'bad-delimiter');
  });
  it('works wired into a flow, with default settings', async () => {
    const perms: Permissions = { net: {}, fs: false, env: false, exec: false, code: false, secrets: false, caps: [] };
    const nh = createNodeHost({ nodes: stdImpls(), permissions: perms });
    const f = {
      format: 'initfinity.flow/1',
      id: 'f',
      name: 'f',
      nodes: [
        { id: 'c', type: 'std.const', version: 1, config: { value: [{ a: 'x' }] } },
        { id: 'w', type: 'std.file.convert', version: 1, config: {} },
        { id: 'r', type: 'std.file.extract', version: 1, config: {} },
      ],
      edges: [
        { from: 'c.out', to: 'w.in' },
        { from: 'w.file', to: 'r.in' },
      ],
    };
    const c = compile(f, stdRegistry(), nh.info);
    expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const r = await (await runFlow(c.plan!, nh)).done;
    nh.dispose();
    expect(r.state.outputs).toMatchObject({ 'r.out': [{ a: 'x' }], 'r.count': 1 });
  });
});
