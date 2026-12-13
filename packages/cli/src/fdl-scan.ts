// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { group } from './invariant.js';

export const HEADER = /^(\s*)([A-Za-z0-9_-]+)\(([A-Za-z0-9_.-]*)(?:@\d+)?\)/;
export const EDGE =
  /^(\s*)([A-Za-z0-9_$-]+)\.([A-Za-z0-9_.-]+)(\s*-(?:[a-z]+-)?>\s*)([A-Za-z0-9_$-]+)\.([A-Za-z0-9_.-]*)/;
export const lines = (text: string) => text.split(/\r\n?|\n/);

export interface NodeAt {
  id: string;
  type: string;
  line: number;
  idStart: number;
}
export interface EdgeAt {
  line: number;
  from: { node: string; port: string; start: number };
  to: { node: string; port: string; start: number };
}

export function scan(text: string): { nodes: NodeAt[]; edges: EdgeAt[] } {
  const nodes: NodeAt[] = [];
  const edges: EdgeAt[] = [];
  lines(text).forEach((l, line) => {
    const h = HEADER.exec(l);
    if (h) {
      nodes.push({ id: group(h, 2), type: group(h, 3), line, idStart: group(h, 1).length });
      return;
    }
    const e = EDGE.exec(l);
    if (e)
      edges.push({
        line,
        from: { node: group(e, 2), port: group(e, 3), start: group(e, 1).length },
        to: {
          node: group(e, 5),
          port: group(e, 6),
          start: group(e, 1).length + group(e, 2).length + 1 + group(e, 3).length + group(e, 4).length,
        },
      });
  });
  return { nodes, edges };
}
