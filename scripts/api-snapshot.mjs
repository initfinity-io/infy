// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Writes the public API of each library to etc/<package>.api.json: every name an entry point exports, its kind, and
// its declaration as the built .d.ts prints it. Run after `pnpm build`.
//   node scripts/api-snapshot.mjs           rewrite the snapshots
//   node scripts/api-snapshot.mjs --check   exit 1 when a snapshot differs from the committed file
// A declaration tagged `@internal` is left out.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LIBRARIES = [
  'catalog',
  'cli',
  'client',
  'fdl',
  'flow-schema',
  'host-node',
  'node-api',
  'nodes-std',
  'plugin-sdk',
  'runtime',
  'sdk',
  'toolchain',
];

/** The type declaration file of each `exports` entry of a package. */
function entries(pkg) {
  const dir = path.join(ROOT, 'packages', pkg);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const out = [];
  for (const [key, target] of Object.entries(manifest.exports ?? {})) {
    const file = typeof target === 'string' ? target : (target.types ?? target.import ?? target.default);
    if (typeof file !== 'string' || !/^\.\/dist\/.*\.(d\.ts|js)$/.test(file)) continue;
    const dts = path.join(dir, file.replace(/\.js$/, '.d.ts'));
    if (existsSync(dts)) out.push({ key, dts });
  }
  return out;
}

const KINDS = [
  [ts.SymbolFlags.Class, 'class'],
  [ts.SymbolFlags.Interface, 'interface'],
  [ts.SymbolFlags.TypeAlias, 'type'],
  [ts.SymbolFlags.Enum, 'enum'],
  [ts.SymbolFlags.Function, 'function'],
  [ts.SymbolFlags.Variable, 'const'],
  [ts.SymbolFlags.NamespaceModule, 'namespace'],
];
const kindOf = (sym) =>
  KINDS.filter(([f]) => sym.flags & f)
    .map(([, k]) => k)
    .join('+') || 'other';

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });

function describe(program, pkg) {
  const checker = program.getTypeChecker();
  const own = path.join(ROOT, 'packages', pkg) + path.sep;
  const result = {};
  for (const { key, dts } of entries(pkg)) {
    const sf = program.getSourceFile(dts);
    const mod = sf && checker.getSymbolAtLocation(sf);
    const list = [];
    for (const exp of mod ? checker.getExportsOfModule(mod) : []) {
      const sym = exp.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exp) : exp;
      const decls = sym.declarations ?? [];
      if (decls.some((d) => ts.getJSDocTags(d).some((t) => t.tagName.text === 'internal'))) continue;
      const kind = kindOf(sym);
      const home = decls[0]?.getSourceFile().fileName ?? '';
      let signature;
      if (!home.startsWith(own)) {
        const other = /\/packages\/([^/]+)\//.exec(home)?.[1];
        signature = other ? `re-exported from @initfinity/${other}` : 're-exported';
      } else {
        signature = decls
          .map((d) => printer.printNode(ts.EmitHint.Unspecified, d, d.getSourceFile()).replace(/\s+/g, ' ').trim())
          .join(' ');
      }
      list.push({ name: exp.name, kind, signature });
    }
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    result[key] = list;
  }
  return { package: `@initfinity/${pkg}`, entries: result };
}

export function snapshots() {
  const out = {};
  for (const pkg of LIBRARIES) {
    const files = entries(pkg).map((e) => e.dts);
    if (files.length === 0) throw new Error(`${pkg}: no built .d.ts entry; run pnpm build first`);
    const cfg = ts.readConfigFile(path.join(ROOT, 'packages', pkg, 'tsconfig.json'), ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, path.join(ROOT, 'packages', pkg));
    out[pkg] = `${JSON.stringify(describe(ts.createProgram(files, parsed.options), pkg), null, 2)}\n`;
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const dir = path.join(ROOT, 'etc');
  const drift = [];
  for (const [pkg, text] of Object.entries(snapshots())) {
    const file = path.join(dir, `${pkg}.api.json`);
    if (check) {
      if (!existsSync(file) || readFileSync(file, 'utf8') !== text) drift.push(path.relative(ROOT, file));
    } else {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, text);
    }
  }
  if (check && drift.length > 0) {
    console.error(
      `The public API changed: ${drift.join(', ')}\nRun \`pnpm api:update\`, review the diff, and commit it.`,
    );
    process.exit(1);
  }
  console.log(check ? 'API snapshots match.' : 'API snapshots written to etc/.');
}
