// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Lists the exported symbols of each package's main entry points that have no doc comment.
//   node scripts/guards/export-docs.mjs [--check]
// With --check the exit code is 1 when any symbol is undocumented.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACKAGES = [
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

/** Source entry files of a package: the `exports` targets of dist/*.js mapped back to src/*.ts. */
function entries(pkg) {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, 'packages', pkg, 'package.json'), 'utf8'));
  const out = [];
  for (const [key, target] of Object.entries(manifest.exports ?? {})) {
    const file = typeof target === 'string' ? target : (target.import ?? target.default ?? target.types);
    if (typeof file !== 'string' || !file.startsWith('./dist/') || !/\.(c|m)?js$/.test(file)) continue;
    const src = path.join(ROOT, 'packages', pkg, file.replace('./dist/', 'src/').replace(/\.(c|m)?js$/, '.ts'));
    if (existsSync(src)) out.push({ key, src });
  }
  return out;
}

const hasDoc = (decl) => {
  const nodes = ts.isVariableDeclaration(decl) ? [decl.parent.parent, decl] : [decl];
  return nodes.some((n) =>
    ts.getJSDocCommentsAndTags(n).some((d) => ts.isJSDoc(d) && ts.getTextOfJSDocComment(d.comment)),
  );
};

export function undocumented() {
  const missing = [];
  for (const pkg of PACKAGES) {
    const files = entries(pkg);
    const cfg = ts.readConfigFile(path.join(ROOT, 'packages', pkg, 'tsconfig.json'), ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, path.join(ROOT, 'packages', pkg));
    const program = ts.createProgram(
      files.map((f) => f.src),
      parsed.options,
    );
    const checker = program.getTypeChecker();
    for (const { key, src } of files) {
      const sf = program.getSourceFile(src);
      const mod = sf && checker.getSymbolAtLocation(sf);
      if (!mod) continue;
      for (const exp of checker.getExportsOfModule(mod)) {
        const sym = exp.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exp) : exp;
        const decls = sym.declarations ?? [];
        if (decls.length === 0 || decls.some(hasDoc)) continue;
        const d = decls[0];
        const where = d.getSourceFile();
        const rel = path.relative(ROOT, where.fileName);
        if (rel.includes('node_modules') || rel.startsWith('..') || rel.includes('/dist/')) continue;
        // Generated files carry their documentation in the source of the generator.
        if (where.text.startsWith('// Generated from')) continue;
        const line = where.getLineAndCharacterOfPosition(d.getStart()).line + 1;
        missing.push({ pkg, entry: key, name: exp.name, file: rel, line });
      }
    }
  }
  return missing;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const missing = undocumented();
  for (const m of missing) console.log(`${m.pkg}${m.entry === '.' ? '' : m.entry}\t${m.name}\t${m.file}:${m.line}`);
  console.error(`${missing.length} exported symbol(s) without a doc comment`);
  if (process.argv.includes('--check') && missing.length > 0) process.exit(1);
}
