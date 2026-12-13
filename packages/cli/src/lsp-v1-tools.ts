// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { formatFlowFdl, parseFlowFdl } from '@initfinity/fdl';
import { checkV1 } from './check-v1.js';
import { EDGE, HEADER, lines, scan } from './fdl-scan.js';
import { group } from './invariant.js';
import { distance, type Position, type Range, type V1Graph } from './lsp-v1-shared.js';

export const graph = (text: string): V1Graph | null => {
  const p = parseFlowFdl(text);
  if (!p.flow) return null;
  const at = new Map(scan(text).nodes.map((n) => [n.id, n.line]));
  const edges = p.flow.edges.map((e) => {
    const [from = '', fromPort = ''] = String(e.from).split('.');
    const [to = '', toPort = ''] = String(e.to).split('.');
    return { from, fromPort, to, toPort, loop: e.kind === 'loop' };
  });
  // Longest path from a node with nothing in front of it; whatever never settles is on a cycle and goes in the last column.
  const ids = p.flow.nodes.map((n) => n.id);
  const forward = edges.filter((e) => !e.loop && e.from !== e.to);
  const layer = new Map<string, number>();
  const pending = new Map(ids.map((id) => [id, forward.filter((e) => e.to === id).length]));
  const queue = ids.filter((id) => pending.get(id) === 0);
  queue.forEach((id) => layer.set(id, 0));
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    for (const e of forward.filter((x) => x.from === id)) {
      layer.set(e.to, Math.max(layer.get(e.to) ?? 0, (layer.get(id) ?? 0) + 1));
      pending.set(e.to, (pending.get(e.to) ?? 0) - 1);
      if (pending.get(e.to) === 0) queue.push(e.to);
    }
  }
  const cyclic = new Set(ids.filter((id) => !queue.includes(id) && (pending.get(id) ?? 0) > 0));
  const last =
    Math.max(0, ...[...layer.entries()].filter(([id]) => !cyclic.has(id)).map(([, l]) => l)) + (cyclic.size ? 1 : 0);
  const rows = new Map<number, number>();
  const fedBy = new Set(edges.map((e) => e.to));
  const sinks = new Set(ids.filter((id) => !edges.some((e) => e.from === id)));
  return {
    name: p.flow.name,
    nodes: p.flow.nodes.map((n) => {
      const l = cyclic.has(n.id) ? last : (layer.get(n.id) ?? 0);
      const row = rows.get(l) ?? 0;
      rows.set(l, row + 1);
      return {
        id: n.id,
        type: n.type,
        category: !fedBy.has(n.id) ? 'source' : sinks.has(n.id) ? 'sink' : 'processor',
        layer: l,
        row,
        line: at.get(n.id) ?? 0,
        cyclic: cyclic.has(n.id),
      };
    }),
    edges: edges.map(({ loop: _loop, ...e }) => e),
  };
};

export const codeActions = (
  types: string[],
  text: string,
  uri: string,
  found: Array<{ range: Range; code?: string; data?: unknown }>,
) => {
  const all = lines(text);
  const { nodes, edges } = scan(text);
  const out: Array<Record<string, unknown>> = [];
  const edit = (title: string, range: Range, newText: string, diagnostic: unknown, preferred = false) =>
    out.push({
      title,
      kind: 'quickfix',
      diagnostics: [diagnostic],
      ...(preferred ? { isPreferred: true } : {}),
      edit: { changes: { [uri]: [{ range, newText }] } },
    });
  for (const d of found) {
    const data = (d.data ?? {}) as {
      found?: unknown;
      fixes?: Array<{ title: string; patch?: Array<{ op: string; path: string; value?: unknown }> }>;
    };
    // A mistyped node type: offer the closest listed ones.
    if (d.code === 'IF1001' && typeof data.found === 'string' && !data.found.startsWith('app.')) {
      const node = nodes.find((n) => n.line === d.range.start.line);
      if (node && node.type === data.found) {
        const start = node.idStart + node.id.length + 1;
        const range = {
          start: { line: node.line, character: start },
          end: { line: node.line, character: start + node.type.length },
        };
        const near = types
          .map((t) => ({ t, d: distance(data.found as string, t) }))
          .filter((x) => x.d <= Math.max(2, Math.floor(node.type.length / 3)))
          .sort((a, b) => a.d - b.d)
          .slice(0, 3);
        near.forEach((x, i) => edit(`Change the type to ${x.t}`, range, x.t, d, i === 0));
      }
    }
    // A fix the compiler attached: a port rename or turning a loop edge into an ordinary one.
    for (const fix of data.fixes ?? []) {
      const op = fix.patch?.[0];
      const m = op && /^\/edges\/(\d+)\/(from|to|kind)$/.exec(op.path);
      const e = m ? edges[Number(m[1])] : undefined;
      if (!op || !m || !e) continue;
      if (m[2] === 'kind' && op.op === 'remove') {
        const line = all[e.line] ?? '';
        const arrow = /-loop->/.exec(line);
        if (arrow)
          edit(
            fix.title,
            {
              start: { line: e.line, character: arrow.index },
              end: { line: e.line, character: arrow.index + arrow[0].length },
            },
            '->',
            d,
          );
      } else if ((m[2] === 'from' || m[2] === 'to') && op.op === 'replace' && typeof op.value === 'string') {
        const side = m[2] === 'from' ? e.from : e.to;
        const old = `${side.node}.${side.port}`;
        edit(
          fix.title,
          {
            start: { line: e.line, character: side.start },
            end: { line: e.line, character: side.start + old.length },
          },
          op.value,
          d,
        );
      }
    }
  }
  const fmt = formatFlowFdl(text);
  if (fmt.ok && fmt.changed)
    out.push({
      title: 'Format the flow',
      kind: 'source.fixAll',
      edit: {
        changes: {
          [uri]: [
            {
              range: { start: { line: 0, character: 0 }, end: { line: all.length, character: 0 } },
              newText: fmt.text,
            },
          ],
        },
      },
    });
  return out;
};

export async function diagnose(text: string) {
  const { diagnostics } = await checkV1(text, '.fdl', false);
  const { nodes, edges } = scan(text);
  const all = lines(text);
  return diagnostics.map((d) => {
    let range: Range | undefined;
    const edge = /^\/edges\/(\d+)/.exec(d.path ?? '');
    const node = /^\/nodes\/(\d+)/.exec(d.path ?? '');
    const n = d.nodeId ? nodes.find((x) => x.id === d.nodeId) : node ? nodes[Number(node[1])] : undefined;
    const e = edge ? edges[Number(edge[1])] : undefined;
    if (e) {
      range = {
        start: { line: e.line, character: e.from.start },
        end: { line: e.line, character: (all[e.line] ?? '').trimEnd().length },
      };
    } else if (n)
      range = {
        start: { line: n.line, character: n.idStart },
        end: { line: n.line, character: n.idStart + n.id.length },
      };
    else {
      const line = Math.max(0, d.line - 1);
      const start = Math.max(0, d.column - 1);
      range = {
        start: { line, character: start },
        end: { line, character: d.endColumn ? d.endColumn - 1 : start + 1 },
      };
    }
    return {
      range,
      severity: d.severity === 'error' ? 1 : 2,
      code: d.code,
      source: 'initfinity',
      message: d.message,
      ...(d.found !== undefined || d.fixes ? { data: { found: d.found, fixes: d.fixes } } : {}),
    };
  });
}

export const symbols = (text: string) => {
  const all = lines(text);
  return scan(text).nodes.map((h) => ({
    name: h.id,
    detail: h.type,
    kind: 5,
    range: { start: { line: h.line, character: 0 }, end: { line: h.line, character: (all[h.line] ?? '').length } },
    selectionRange: {
      start: { line: h.line, character: h.idStart },
      end: { line: h.line, character: h.idStart + h.id.length },
    },
  }));
};

export const idAt = (text: string, pos: Position) => {
  const line = lines(text)[pos.line] ?? '';
  const h = HEADER.exec(line);
  const at = (s: number, id: string) => ({
    id,
    range: { start: { line: pos.line, character: s }, end: { line: pos.line, character: s + id.length } },
  });
  if (h) {
    const s = group(h, 1).length;
    return pos.character >= s && pos.character <= s + group(h, 2).length ? at(s, group(h, 2)) : undefined;
  }
  const e = EDGE.exec(line);
  if (!e) return undefined;
  const fromStart = group(e, 1).length,
    toStart = fromStart + group(e, 2).length + 1 + group(e, 3).length + group(e, 4).length;
  if (pos.character >= fromStart && pos.character <= fromStart + group(e, 2).length) return at(fromStart, group(e, 2));
  if (pos.character >= toStart && pos.character <= toStart + group(e, 5).length) return at(toStart, group(e, 5));
  return undefined;
};

export const references = (text: string, pos: Position, includeDeclaration: boolean): Range[] => {
  const hit = idAt(text, pos);
  if (!hit) return [];
  const { nodes, edges } = scan(text);
  const out: Range[] = [];
  const r = (line: number, s: number, id: string): Range => ({
    start: { line, character: s },
    end: { line, character: s + id.length },
  });
  if (includeDeclaration) for (const n of nodes) if (n.id === hit.id) out.push(r(n.line, n.idStart, n.id));
  for (const e of edges) {
    if (e.from.node === hit.id) out.push(r(e.line, e.from.start, hit.id));
    if (e.to.node === hit.id) out.push(r(e.line, e.to.start, hit.id));
  }
  return out;
};

export const definition = (text: string, pos: Position, uri: string) => {
  const hit = idAt(text, pos);
  if (!hit || HEADER.test(lines(text)[pos.line] ?? '')) return null;
  const target = scan(text).nodes.find((n) => n.id === hit.id);
  return target
    ? {
        uri,
        range: {
          start: { line: target.line, character: target.idStart },
          end: { line: target.line, character: target.idStart + target.id.length },
        },
      }
    : null;
};

export const formatting = (text: string) => {
  const r = formatFlowFdl(text);
  if (!r.ok || !r.changed) return [];
  return [
    { range: { start: { line: 0, character: 0 }, end: { line: lines(text).length, character: 0 } }, newText: r.text },
  ];
};
