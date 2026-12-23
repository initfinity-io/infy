// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { defineNode, field, type Json, NodeError, port } from '@initfinity/node-api';

const MAX_CHARS = 1_000_000;
const MAX_DEPTH = 64;
const MAX_ELEMENTS = 100_000;
const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
type Obj = { [k: string]: Json };

const ENTITIES: { [k: string]: string } = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** Replaces the five predefined entities and numeric references. Anything else is refused: no entity is ever defined or fetched. */
function unescapeXml(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (_m, ref: string) => {
    if (ref.startsWith('#')) {
      const cp = ref[1] === 'x' ? Number.parseInt(ref.slice(2), 16) : Number.parseInt(ref.slice(1), 10);
      if (!Number.isInteger(cp) || cp < 1 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))
        throw new NodeError('bad-xml', `The character reference &${ref}; is not valid.`);
      return String.fromCodePoint(cp);
    }
    const hit = ENTITIES[ref];
    if (hit === undefined) throw new NodeError('bad-xml', `The entity &${ref}; is not defined.`);
    return hit;
  });
}

interface Cx {
  s: string;
  i: number;
  elements: number;
  trim: boolean;
  attrs: boolean;
}

const fail = (cx: Cx, msg: string): never => {
  const line = cx.s.slice(0, cx.i).split('\n').length;
  throw new NodeError('bad-xml', `${msg} (line ${line}).`);
};

function skipSpace(cx: Cx): void {
  while (cx.i < cx.s.length && /\s/.test(cx.s[cx.i] as string)) cx.i++;
}

function readName(cx: Cx): string {
  const start = cx.i;
  while (cx.i < cx.s.length && /[A-Za-z0-9_.:-]/.test(cx.s[cx.i] as string)) cx.i++;
  const name = cx.s.slice(start, cx.i);
  if (!NAME.test(name)) fail(cx, 'Expected a name');
  if (UNSAFE.has(name)) fail(cx, `The name "${name}" is not allowed`);
  return name;
}

/** Adds `value` under `key`; a repeated key becomes a list. */
function add(o: Obj, key: string, value: Json): void {
  if (!Object.hasOwn(o, key)) o[key] = value;
  else {
    const have = o[key] as Json;
    o[key] = Array.isArray(have) ? [...have, value] : [have, value];
  }
}

/** Reads one element; `cx.i` is at its `<`. */
function element(cx: Cx, depth: number): { name: string; value: Json } {
  if (depth > MAX_DEPTH) fail(cx, `Elements are nested more than ${MAX_DEPTH} deep`);
  if (++cx.elements > MAX_ELEMENTS) fail(cx, `There are more than ${MAX_ELEMENTS} elements`);
  cx.i++; // <
  const name = readName(cx);
  const obj: Obj = Object.create(null) as Obj;
  let hasAttr = false;
  for (;;) {
    skipSpace(cx);
    const ch = cx.s[cx.i];
    if (ch === '/' || ch === '>') break;
    if (ch === undefined) fail(cx, `The element <${name}> is not closed`);
    const attr = readName(cx);
    skipSpace(cx);
    if (cx.s[cx.i] !== '=') fail(cx, `The attribute ${attr} has no value`);
    cx.i++;
    skipSpace(cx);
    const q = cx.s[cx.i];
    if (q !== '"' && q !== "'") fail(cx, `The attribute ${attr} needs a quoted value`);
    const end = cx.s.indexOf(q as string, cx.i + 1);
    if (end < 0) fail(cx, `The attribute ${attr} is not closed`);
    const raw = cx.s.slice(cx.i + 1, end);
    if (raw.includes('<')) fail(cx, `The attribute ${attr} contains "<"`);
    cx.i = end + 1;
    if (cx.attrs) {
      if (Object.hasOwn(obj, `@${attr}`)) fail(cx, `The attribute ${attr} is repeated`);
      obj[`@${attr}`] = unescapeXml(raw);
      hasAttr = true;
    }
  }
  if (cx.s[cx.i] === '/') {
    if (cx.s[cx.i + 1] !== '>') fail(cx, 'Expected ">"');
    cx.i += 2;
    return { name, value: hasAttr ? { ...obj } : '' };
  }
  cx.i++; // >
  let text = '';
  let hasChild = false;
  for (;;) {
    const lt = cx.s.indexOf('<', cx.i);
    if (lt < 0) fail(cx, `The element <${name}> is not closed`);
    text += unescapeXml(cx.s.slice(cx.i, lt));
    cx.i = lt;
    if (cx.s.startsWith('</', cx.i)) {
      cx.i += 2;
      const close = readName(cx);
      skipSpace(cx);
      if (close !== name || cx.s[cx.i] !== '>') fail(cx, `Expected </${name}>`);
      cx.i++;
      break;
    }
    if (cx.s.startsWith('<!--', cx.i)) {
      const end = cx.s.indexOf('-->', cx.i + 4);
      if (end < 0) fail(cx, 'A comment is not closed');
      cx.i = end + 3;
    } else if (cx.s.startsWith('<![CDATA[', cx.i)) {
      const end = cx.s.indexOf(']]>', cx.i + 9);
      if (end < 0) fail(cx, 'A CDATA section is not closed');
      text += cx.s.slice(cx.i + 9, end);
      cx.i = end + 3;
    } else if (cx.s.startsWith('<?', cx.i)) {
      const end = cx.s.indexOf('?>', cx.i + 2);
      if (end < 0) fail(cx, 'A processing instruction is not closed');
      cx.i = end + 2;
    } else if (cx.s.startsWith('<!', cx.i)) {
      fail(cx, 'Declarations are not allowed inside an element');
    } else {
      const child = element(cx, depth + 1);
      add(obj, child.name, child.value);
      hasChild = true;
    }
  }
  const body = cx.trim ? text.trim() : text;
  if (!hasChild && !hasAttr) return { name, value: body };
  if (body !== '' && (cx.trim ? body : body.trim() !== '')) obj['#text'] = body;
  return { name, value: { ...obj } };
}

/** Parses XML text into JSON. Throws `bad-xml` for anything malformed, and refuses a document type declaration. */
export function parseXml(text: string, opts: { trim?: boolean; attributes?: boolean } = {}): Json {
  if (text.length > MAX_CHARS) throw new NodeError('too-long', `The XML is longer than ${MAX_CHARS} characters.`);
  const cx: Cx = { s: text, i: 0, elements: 0, trim: opts.trim !== false, attrs: opts.attributes !== false };
  // The prolog may hold a declaration, comments, and processing instructions; a DOCTYPE is how entity tricks start, so it is refused.
  for (;;) {
    skipSpace(cx);
    if (cx.s.startsWith('<?', cx.i)) {
      const end = cx.s.indexOf('?>', cx.i + 2);
      if (end < 0) fail(cx, 'A processing instruction is not closed');
      cx.i = end + 2;
    } else if (cx.s.startsWith('<!--', cx.i)) {
      const end = cx.s.indexOf('-->', cx.i + 4);
      if (end < 0) fail(cx, 'A comment is not closed');
      cx.i = end + 3;
    } else if (/^<!(DOCTYPE|ENTITY)/i.test(cx.s.slice(cx.i, cx.i + 9))) {
      throw new NodeError('xml-dtd', 'A document type declaration is not allowed.');
    } else break;
  }
  if (cx.s[cx.i] !== '<') fail(cx, 'Expected a root element');
  const root = element(cx, 1);
  for (;;) {
    skipSpace(cx);
    if (cx.i >= cx.s.length) break;
    if (cx.s.startsWith('<!--', cx.i)) {
      const end = cx.s.indexOf('-->', cx.i + 4);
      if (end < 0) fail(cx, 'A comment is not closed');
      cx.i = end + 3;
    } else if (cx.s.startsWith('<?', cx.i)) {
      const end = cx.s.indexOf('?>', cx.i + 2);
      if (end < 0) fail(cx, 'A processing instruction is not closed');
      cx.i = end + 2;
    } else fail(cx, 'There is content after the root element');
  }
  return { [root.name]: root.value };
}

const escapeText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string): string => escapeText(s).replace(/"/g, '&quot;');
const scalar = (v: Json): string => (v === null ? '' : String(v));
// A character XML 1.0 cannot hold would make the output unreadable, so it is refused instead of written.
const BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/;

function write(name: string, value: Json, depth: number, pretty: boolean, out: string[], state: { n: number }): void {
  if (depth > MAX_DEPTH) throw new NodeError('too-deep', `Elements are nested more than ${MAX_DEPTH} deep.`);
  if (!NAME.test(name) || UNSAFE.has(name)) throw new NodeError('bad-name', `"${name}" cannot be an element name.`);
  if (Array.isArray(value)) {
    for (const item of value) write(name, item, depth, pretty, out, state);
    return;
  }
  if (++state.n > MAX_ELEMENTS) throw new NodeError('too-many', `The result would pass ${MAX_ELEMENTS} elements.`);
  const pad = pretty ? '  '.repeat(depth - 1) : '';
  const nl = pretty ? '\n' : '';
  if (value === null || typeof value !== 'object') {
    const text = scalar(value);
    if (BAD_CHARS.test(text))
      throw new NodeError('bad-char', `The text of <${name}> holds a character XML cannot hold.`);
    out.push(`${pad}<${name}>${escapeText(text)}</${name}>${nl}`);
    return;
  }
  let attrs = '';
  let text = '';
  const kids: [string, Json][] = [];
  for (const [k, v] of Object.entries(value)) {
    if (k.startsWith('@')) {
      const an = k.slice(1);
      if (!NAME.test(an) || UNSAFE.has(an)) throw new NodeError('bad-name', `"${an}" cannot be an attribute name.`);
      if (v !== null && typeof v === 'object')
        throw new NodeError('bad-attribute', `The attribute ${an} must be text, a number, or a boolean.`);
      if (BAD_CHARS.test(scalar(v)))
        throw new NodeError('bad-char', `The attribute ${an} holds a character XML cannot hold.`);
      attrs += ` ${an}="${escapeAttr(scalar(v))}"`;
    } else if (k === '#text') text = scalar(v);
    else kids.push([k, v]);
  }
  if (BAD_CHARS.test(text)) throw new NodeError('bad-char', `The text of <${name}> holds a character XML cannot hold.`);
  if (kids.length === 0) {
    out.push(
      text === '' ? `${pad}<${name}${attrs}/>${nl}` : `${pad}<${name}${attrs}>${escapeText(text)}</${name}>${nl}`,
    );
    return;
  }
  out.push(`${pad}<${name}${attrs}>${nl}`);
  if (text !== '') out.push(`${pretty ? `${pad}  ` : ''}${escapeText(text)}${nl}`);
  for (const [k, v] of kids) write(k, v, depth + 1, pretty, out, state);
  out.push(`${pad}</${name}>${nl}`);
}

/** Writes JSON as XML text. A single-key object names the root element; otherwise `root` does. */
export function buildXml(value: Json, opts: { root?: string; declaration?: boolean; pretty?: boolean }): string {
  const keys = value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : [];
  const single = keys.length === 1 && !(keys[0] as string).startsWith('@') && keys[0] !== '#text';
  const root = single ? (keys[0] as string) : (opts.root ?? 'root');
  const body = single ? (value as Obj)[root] : value;
  const out: string[] = [];
  if (opts.declaration !== false) out.push(`<?xml version="1.0" encoding="UTF-8"?>${opts.pretty ? '\n' : ''}`);
  write(root, body as Json, 1, opts.pretty === true, out, { n: 0 });
  const xml = out.join('');
  if (xml.length > MAX_CHARS) throw new NodeError('too-long', `The result is longer than ${MAX_CHARS} characters.`);
  return opts.pretty ? xml.trimEnd() : xml;
}

/**
 * XML text to JSON. The root element's name is the one key of the result. An element with no attributes or children is its
 * text; otherwise it is an object where attributes are keys that start with `@`, text mixed in with children is `#text`, and a
 * repeated child becomes a list. A document type declaration is refused and no entity beyond the five predefined ones is read.
 */
export const xmlParse = defineNode({
  type: 'xml.parse',
  version: 1,
  inputs: { in: port.string() },
  outputs: { out: port.any() },
  config: { trim: field.boolean({ default: true }), attributes: field.boolean({ default: true }) },
  run: ({ in: text }, ctx) => {
    if (typeof text !== 'string') throw new NodeError('not-text', 'The input must be XML text.');
    return { out: parseXml(text, { trim: ctx.config.trim !== false, attributes: ctx.config.attributes !== false }) };
  },
});

/** JSON to XML text, the reverse of `xml.parse`: `@name` keys are attributes, `#text` is text, and a list repeats its element. */
export const xmlBuild = defineNode({
  type: 'xml.build',
  version: 1,
  inputs: { in: port.any() },
  outputs: { out: port.string() },
  config: {
    root: field.string({ default: 'root' }),
    declaration: field.boolean({ default: true }),
    pretty: field.boolean({ default: false }),
  },
  run: ({ in: value }, ctx) => ({
    out: buildXml(value as Json, {
      root: String(ctx.config.root ?? 'root') || 'root',
      declaration: ctx.config.declaration !== false,
      pretty: ctx.config.pretty === true,
    }),
  }),
});
