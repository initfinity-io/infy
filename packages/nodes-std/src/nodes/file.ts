// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, type Json, NodeError, port } from '@initfinity/node-api';
import { decodeBytes, encodeBytes } from './bytes.js';

/** A file is plain JSON, because values are: its bytes ride along as base64. */
export type FileValue = { name: string; mime: string; size: number; base64: string };

const MAX_BYTES = 5_000_000;
const MAX_ROWS = 100_000;
const FORMATS = ['csv', 'json', 'ndjson', 'text'] as const;
const MIMES: { [k: string]: string } = {
  csv: 'text/csv',
  json: 'application/json',
  ndjson: 'application/x-ndjson',
  text: 'text/plain',
};
const EXTS: { [k: string]: string } = { csv: 'csv', json: 'json', ndjson: 'ndjson', text: 'txt' };

const isRecord = (v: unknown): v is { [k: string]: Json } => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Sheet formulas run when a cell starts with one of these, so `safe` defuses it with a leading quote mark. */
const FORMULA = /^[=+\-@\t\r]/;

/** RFC 4180: quote a cell holding the delimiter, a quote, or a line break, and double any quote inside it. */
export function writeCsv(rows: Json[], delimiter: string, opts: { headers?: string[]; safe?: boolean } = {}): string {
  const cell = (v: Json | undefined): string => {
    let s =
      v === undefined || v === null
        ? ''
        : typeof v === 'string'
          ? v
          : typeof v === 'object'
            ? JSON.stringify(v)
            : String(v);
    if (opts.safe && typeof v === 'string' && FORMULA.test(s)) s = `'${s}`;
    return s.includes(delimiter) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  if (rows.length === 0) return '';
  const objects = rows.every(isRecord);
  const headers = objects ? (opts.headers ?? [...new Set(rows.flatMap((r) => Object.keys(r as object)))]) : undefined;
  const lines: string[] = [];
  if (headers) lines.push(headers.map((h) => cell(h)).join(delimiter));
  for (const r of rows) {
    const values = headers ? headers.map((h) => (r as { [k: string]: Json })[h]) : Array.isArray(r) ? r : [r];
    lines.push(values.map(cell).join(delimiter));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** RFC 4180 into a grid of cells: quoted cells may hold the delimiter, doubled quotes, and line breaks. */
export function readCsv(text: string, delimiter: string): string[][] {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  const endRow = () => {
    row.push(cell);
    cell = '';
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    row = [];
    if (rows.length > MAX_ROWS + 1) throw new NodeError('too-many', `The file has more than ${MAX_ROWS} rows.`);
  };
  while (i < body.length) {
    const ch = body[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else cell += ch;
      i++;
    } else if (ch === '"' && cell === '') {
      quoted = true;
      i++;
    } else if (body.startsWith(delimiter, i)) {
      row.push(cell);
      cell = '';
      i += delimiter.length;
    } else if (ch === '\r' || ch === '\n') {
      endRow();
      i += ch === '\r' && body[i + 1] === '\n' ? 2 : 1;
    } else {
      cell += ch;
      i++;
    }
  }
  if (quoted) throw new NodeError('bad-csv', 'A quoted cell is never closed.');
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

const utf8 = (bytes: Uint8Array): string => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new NodeError('not-text', 'The file is not valid UTF-8 text.');
  }
};

const delimiterOf = (v: unknown): string => {
  const d = typeof v === 'string' && v !== '' ? (v === '\\t' ? '\t' : v) : ',';
  if (/["\r\n]/.test(d)) throw new NodeError('bad-delimiter', 'The delimiter cannot be a quote or a line break.');
  return d;
};

/** Rows, an object, or text in; a file out (name, type, size, and the bytes as base64). */
export const fileConvert = defineNode({
  type: 'file.convert',
  version: 1,
  inputs: { in: port.any() },
  outputs: { file: port.any(), text: port.string() },
  config: {
    format: field.select(FORMATS, 'csv'),
    name: field.string({ default: 'data' }),
    delimiter: field.string({ default: ',' }),
    safe: field.boolean({ default: false }),
  },
  run: ({ in: value }, ctx) => {
    const format = String(ctx.config.format ?? 'csv');
    if (!(FORMATS as readonly string[]).includes(format))
      throw new NodeError('bad-format', `Unknown format ${format}.`);
    const list: Json[] = Array.isArray(value) ? (value as Json[]) : [value as Json];
    let text: string;
    if (format === 'csv') text = writeCsv(list, delimiterOf(ctx.config.delimiter), { safe: ctx.config.safe === true });
    else if (format === 'json') text = JSON.stringify(value ?? null, null, 2);
    else if (format === 'ndjson') text = list.map((r) => JSON.stringify(r)).join('\n') + (list.length ? '\n' : '');
    else if (typeof value === 'string') text = value;
    else throw new NodeError('not-text', 'Text format needs a string input.');
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > MAX_BYTES) throw new NodeError('too-big', `The file is over ${MAX_BYTES} bytes.`);
    const raw = String(ctx.config.name ?? 'data').trim() || 'data';
    const name = raw.replace(/[\\/\0]/g, '_');
    const ext = EXTS[format] as string;
    const file: FileValue = {
      name: name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`,
      mime: MIMES[format] as string,
      size: bytes.length,
      base64: encodeBytes(bytes, 'base64'),
    };
    return { file, text };
  },
});

function bytesOf(input: unknown): Uint8Array {
  const b64 =
    typeof input === 'string' ? input : isRecord(input) && typeof input.base64 === 'string' ? input.base64 : null;
  if (b64 === null) throw new NodeError('not-a-file', 'The input must be a file ({ base64 }) or base64 text.');
  if (b64.length > Math.ceil((MAX_BYTES * 4) / 3) + 4)
    throw new NodeError('too-big', `The file is over ${MAX_BYTES} bytes.`);
  return decodeBytes(b64.replace(/\s+/g, ''), 'base64', 'file');
}

/** A file in (or base64 text); its contents out as rows, JSON, lines, or text. */
export const fileExtract = defineNode({
  type: 'file.extract',
  version: 1,
  inputs: { in: port.any() },
  outputs: { out: port.any(), count: port.number() },
  config: {
    format: field.select(FORMATS, 'csv'),
    delimiter: field.string({ default: ',' }),
    header: field.boolean({ default: true }),
  },
  run: ({ in: input }, ctx) => {
    const format = String(ctx.config.format ?? 'csv');
    const text = utf8(bytesOf(input));
    if (format === 'text') return { out: text, count: text.length };
    if (format === 'json') {
      try {
        const out = JSON.parse(text) as Json;
        return { out, count: Array.isArray(out) ? out.length : 1 };
      } catch {
        throw new NodeError('bad-json', 'The file is not valid JSON.');
      }
    }
    if (format === 'ndjson') {
      const out = text
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .map((l, i) => {
          try {
            return JSON.parse(l) as Json;
          } catch {
            throw new NodeError('bad-json', `Line ${i + 1} is not valid JSON.`);
          }
        });
      return { out, count: out.length };
    }
    if (format !== 'csv') throw new NodeError('bad-format', `Unknown format ${format}.`);
    const grid = readCsv(text, delimiterOf(ctx.config.delimiter));
    if (ctx.config.header === false) return { out: grid, count: grid.length };
    const [head = [], ...rest] = grid;
    const names = head.map((h, i) => h || `col${i}`);
    const out = rest.map((cells) => {
      const o: { [k: string]: Json } = Object.create(null);
      names.forEach((n, i) => {
        if (n === '__proto__') throw new NodeError('bad-header', 'A column is named __proto__.');
        o[n] = cells[i] ?? '';
      });
      return { ...o };
    });
    return { out, count: out.length };
  },
});
