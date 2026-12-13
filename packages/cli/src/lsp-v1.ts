// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { parseFlowFdl } from '@initfinity/fdl';
import type { Registry } from '@initfinity/runtime';
import { HEADER, lines, scan } from './fdl-scan.js';
import { group } from './invariant.js';
import { type Def, md, type Port, type Position, type Range, type V1Language, word } from './lsp-v1-shared.js';
import { codeActions, definition, diagnose, formatting, graph, idAt, references, symbols } from './lsp-v1-tools.js';
import { planFlowV1 } from './plan-v1.js';

export { isFdl1, type Position, type Range, type V1Graph, type V1Language } from './lsp-v1-shared.js';

/** Language-server features for `#fdl 1` files (the initfinity.flow/1 text form). Plain functions over the document text. */
export async function createV1Language(): Promise<V1Language> {
  const std = await import('@initfinity/nodes-std');
  const registry: Registry = std.stdRegistry();
  const types = std.stdNodes.map((d) => `std.${d.type}`);
  const defOf = (type: string, config?: Record<string, never>): Def | undefined => {
    const r = registry.resolve(type) as
      | {
          manifest: Partial<Def>;
          ports?: (c: Record<string, never>) => { inputs?: Record<string, Port>; outputs?: Record<string, Port> };
        }
      | undefined;
    if (!r) return undefined;
    const dyn = r.ports && config ? r.ports(config) : undefined;
    return {
      inputs: dyn?.inputs ?? r.manifest.inputs ?? {},
      outputs: dyn?.outputs ?? r.manifest.outputs ?? {},
      config: r.manifest.config ?? {},
      needs: r.manifest.needs ?? [],
    };
  };
  /** The node's config as parsed, so a `std.code` node's declared ports show up. */
  const configs = (text: string): Map<string, Record<string, never>> => {
    const p = parseFlowFdl(text);
    return new Map((p.flow?.nodes ?? []).map((n) => [n.id, n.config as Record<string, never>]));
  };
  const ports = (d: Def, dir: 'inputs' | 'outputs') => Object.entries(d[dir]).map(([id, p]) => ({ id, ...p }));
  const portText = (p: Port & { id: string }) => `\`${p.id}\` (${p.kind}${p.optional ? ', optional' : ''})`;
  const typeDoc = (type: string, d: Def) =>
    md([
      `**\`${type}\`**`,
      ports(d, 'inputs').length ? `Inputs: ${ports(d, 'inputs').map(portText).join(', ')}` : 'No inputs.',
      ports(d, 'outputs').length ? `Outputs: ${ports(d, 'outputs').map(portText).join(', ')}` : 'No outputs.',
      Object.keys(d.config).length
        ? `Config: ${Object.entries(d.config)
            .map(([k, f]) => `\`${k}\` (${f.kind}${f.optional ? ', optional' : ''})`)
            .join(', ')}`
        : '',
      d.needs.length ? `Needs: ${d.needs.join(', ')}` : '',
    ]);

  async function completion(text: string, pos: Position) {
    const full = lines(text)[pos.line] ?? '';
    const before = full.slice(0, pos.character);
    const { nodes } = scan(text);
    const cfg = configs(text);
    const flowLine = !lines(text).some((l) => /^flow\s/.test(l));
    if (/^\s*$/.test(before)) {
      const items: Array<Record<string, unknown>> = types.map((t) => ({
        label: t,
        kind: 15,
        detail: 'New node',
        insertTextFormat: 2,
        insertText: `\${1:${t
          .split('.')
          .pop()
          ?.replace(/[^A-Za-z0-9_]/g, '_')}}(${t})`,
      }));
      items.push({
        label: 'edge',
        kind: 15,
        detail: 'Connect two nodes',
        insertTextFormat: 2,
        insertText: '${1:a}.${2:out} -> ${3:b}.${4:in}',
      });
      if (flowLine)
        items.push({
          label: 'flow',
          kind: 15,
          detail: 'Flow header',
          insertTextFormat: 2,
          insertText: 'flow "${1:Name}"',
        });
      return { isIncomplete: false, items };
    }
    const typeCtx = /^\s*[A-Za-z0-9_-]+\(([A-Za-z0-9_.-]*)$/.exec(before);
    if (typeCtx) {
      const from = pos.character - group(typeCtx, 1).length;
      return {
        isIncomplete: false,
        items: types.map((t) => ({
          label: t,
          kind: 7,
          textEdit: { range: { start: { line: pos.line, character: from }, end: pos }, newText: t },
        })),
      };
    }
    const header = HEADER.exec(full);
    if (header && before.length > header[0].length) {
      const def = defOf(group(header, 3), cfg.get(group(header, 2)));
      if (!def) return null;
      const valueCtx = /\s([A-Za-z0-9_$-]+)=([^\s"`]*)$/.exec(before);
      if (valueCtx) {
        const f = def.config[group(valueCtx, 1)];
        const values = f?.kind === 'select' ? [...(f.options ?? [])] : f?.kind === 'boolean' ? ['true', 'false'] : [];
        const from = pos.character - group(valueCtx, 2).length;
        return {
          isIncomplete: false,
          items: values.map((v) => ({
            label: v,
            kind: 12,
            textEdit: {
              range: { start: { line: pos.line, character: from }, end: pos },
              newText: /^[A-Za-z0-9_.-]+$/.test(v) ? v : JSON.stringify(v),
            },
          })),
        };
      }
      const keyCtx = /\s([A-Za-z0-9_$-]*)$/.exec(before);
      if (keyCtx) {
        const set = new Set([...full.matchAll(/\s([A-Za-z0-9_$-]+)=/g)].map((m) => m[1]));
        const from = pos.character - group(keyCtx, 1).length;
        return {
          isIncomplete: false,
          items: Object.entries(def.config)
            .filter(([k]) => !set.has(k))
            .map(([k, f]) => ({
              label: k,
              kind: 5,
              detail: f.kind,
              textEdit: { range: { start: { line: pos.line, character: from }, end: pos }, newText: `${k}=` },
            })),
        };
      }
      return null;
    }
    const portCtx = /([A-Za-z0-9_$-]+)\.([A-Za-z0-9_.-]*)$/.exec(before);
    if (portCtx && !full.trimStart().startsWith('#')) {
      const node = nodes.find((n) => n.id === portCtx[1]);
      const def = node ? defOf(node.type, cfg.get(node.id)) : undefined;
      if (!def) return null;
      const right = before.slice(0, portCtx.index).includes('->');
      const from = pos.character - group(portCtx, 2).length;
      return {
        isIncomplete: false,
        items: ports(def, right ? 'inputs' : 'outputs').map((p) => ({
          label: p.id,
          kind: 10,
          detail: `${right ? 'input' : 'output'}, ${p.kind}`,
          textEdit: { range: { start: { line: pos.line, character: from }, end: pos }, newText: p.id },
        })),
      };
    }
    return null;
  }

  async function hover(text: string, pos: Position) {
    const line = lines(text)[pos.line] ?? '';
    const w = word(line, pos.character);
    if (!w) return null;
    const range = { start: { line: pos.line, character: w.start }, end: { line: pos.line, character: w.end } };
    const { nodes } = scan(text);
    const cfg = configs(text);
    const nodeDef = (id: string) => {
      const n = nodes.find((x) => x.id === id);
      return n ? { n, d: defOf(n.type, cfg.get(n.id)) } : undefined;
    };
    const header = HEADER.exec(line);
    if (header) {
      const typeStart = group(header, 1).length + group(header, 2).length + 1;
      const d = defOf(group(header, 3), cfg.get(group(header, 2)));
      const inType = pos.character >= typeStart && pos.character <= typeStart + group(header, 3).length;
      if (inType || w.start === group(header, 1).length)
        return {
          contents: d
            ? typeDoc(group(header, 3), d)
            : md([
                group(header, 3).startsWith('app.')
                  ? `\`${header[3]}\` is available in the Initfinity app.`
                  : `Unknown node type \`${header[3]}\`.`,
              ]),
          range,
        };
      const f = line[w.end] === '=' ? d?.config[w.word] : undefined;
      if (f) {
        return {
          contents: md([
            `\`${w.word}\` - ${f.kind}${f.optional ? ', optional' : ''}`,
            f.default !== undefined ? `Default: \`${JSON.stringify(f.default)}\`` : '',
            f.options ? `Options: ${f.options.map((o) => `\`${o}\``).join(', ')}` : '',
          ]),
          range,
        };
      }
      return null;
    }
    if (line[w.start - 1] === '.') {
      const owner = word(line, w.start - 2);
      const found = owner && nodeDef(owner.word);
      const fd = found ? found.d : undefined;
      const p = fd && ({ ...fd.inputs, ...fd.outputs } as Record<string, Port>)[w.word];
      return fd && p
        ? {
            contents: md([
              `Port \`${w.word}\` - ${fd.outputs[w.word] ? 'output' : 'input'}, ${p.kind}${p.optional ? ', optional' : ''}`,
              p.description ?? '',
            ]),
            range,
          }
        : null;
    }
    if (line[w.end] === '.') {
      const found = nodeDef(w.word);
      return found?.d ? { contents: typeDoc(found.n.type, found.d), range } : null;
    }
    return null;
  }

  async function codeLenses(text: string, uri: string) {
    const all = lines(text);
    const flowLine = Math.max(
      0,
      all.findIndex((l) => /^flow\b/.test(l)),
    );
    const at = (line: number) => ({ start: { line, character: 0 }, end: { line, character: 0 } });
    // Offered even while the file has errors: both commands cope with a flow that does not parse.
    const out: Array<Record<string, unknown>> = [
      { range: at(flowLine), command: { title: 'Open in Initfinity', command: 'initfinity.open', arguments: [uri] } },
      { range: at(flowLine), command: { title: 'Show graph', command: 'initfinity.showGraph', arguments: [uri] } },
    ];
    const p = parseFlowFdl(text);
    if (p.flow) {
      const plan = await planFlowV1(p.flow as never, registry);
      const n = plan.order.length;
      const parts = [`${n} ${n === 1 ? 'node' : 'nodes'}`];
      if (plan.cycles.length) parts.push('has a cycle');
      if (plan.declaration?.needs?.length) parts.push(`needs ${plan.declaration.needs.join(', ')}`);
      out.push({ range: at(flowLine), command: { title: parts.join(', '), command: '' } });
    }
    for (const h of scan(text).nodes) {
      const count = references(text, { line: h.line, character: h.idStart }, false).length;
      out.push({
        range: at(h.line),
        command: {
          title: `${count} ${count === 1 ? 'reference' : 'references'}`,
          command: 'initfinity.showReferences',
          arguments: [uri, h.line, h.idStart],
        },
      });
    }
    return out;
  }

  return {
    diagnose,
    completion,
    hover,
    symbols,
    definition,
    references,
    idAt,
    formatting,
    codeLenses,
    graph,
    codeActions: (text: string, uri: string, found: Array<{ range: Range; code?: string; data?: unknown }>) =>
      codeActions(types, text, uri, found),
  };
}
