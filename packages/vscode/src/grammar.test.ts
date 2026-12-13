// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';

interface Manifest {
  main: string;
  contributes: { languages: { configuration: string }[]; grammars: { path: string }[] };
}
interface Rule {
  match: string;
  begin: string;
}
interface Grammar {
  repository: Record<string, Rule>;
}

const rule = (g: Record<string, Rule>, name: string): Rule => {
  const r = g[name];
  assert.ok(r, name);
  return r;
};

const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')) as T;

test('package.json points at files that exist', () => {
  const pkg = read<Manifest>('package.json');
  for (const f of [pkg.main, pkg.contributes.languages[0]?.configuration, pkg.contributes.grammars[0]?.path]) {
    assert.ok(f);
    assert.ok(fs.existsSync(path.join(__dirname, '..', f)), f);
  }
});

test('every regex in the grammar compiles and rules referenced by include exist', () => {
  const g = read<Grammar>('syntaxes/fdl.tmLanguage.json');
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (['match', 'begin', 'end'].includes(k)) new RegExp(String(v));
      if (k === 'include') assert.ok(g.repository[String(v).slice(1)], `missing rule ${v}`);
      walk(v);
    }
  };
  walk(g);
});

test('the node, edge and header patterns match real FDL lines', () => {
  const g = read<Grammar>('syntaxes/fdl.tmLanguage.json').repository;
  assert.ok(new RegExp(rule(g, 'version').match).test('#fdl 0'));
  assert.ok(new RegExp(rule(g, 'header').match).test('flow "Hello \\"x\\""'));
  const node = new RegExp(rule(g, 'node').begin).exec('- a(number) value=10');
  assert.ok(node);
  assert.deepStrictEqual([node[2], node[4]], ['a', 'number']);
  assert.ok(new RegExp(rule(g, 'edge').match).test('a.out -> cmp.a'));
  assert.ok(!new RegExp(rule(g, 'edge').match).test('a(number) value=1'));
});

test('the grammar reads FDL 1: dotted node types, $input edges and edge kinds', () => {
  const g = read<Grammar>('syntaxes/fdl.tmLanguage.json').repository;
  assert.ok(new RegExp(rule(g, 'version').match).test('#fdl 1'));
  const node = new RegExp(rule(g, 'node').begin).exec('total(std.math) op=add');
  assert.ok(node);
  assert.strictEqual(node[4], 'std.math');
  assert.ok(new RegExp(rule(g, 'edge').match).test('$input.a -> total.a'));
  assert.ok(new RegExp(rule(g, 'edge').match).test('a.out -error-> handler.in'));
});
