export interface Position {
  line: number;
  character: number;
}
export interface Range {
  start: Position;
  end: Position;
}

/** True when the document announces FDL 1. */
export const isFdl1 = (text: string): boolean => /^(?:﻿)?(?:[ \t]*\r?\n)*[ \t]*#fdl[ \t]+1\b/.test(text);

export const word = (line: string, at: number): { word: string; start: number; end: number } | undefined => {
  const ok = (c: string | undefined) => !!c && /[A-Za-z0-9_$-]/.test(c);
  let s = at;
  let e = at;
  while (s > 0 && ok(line[s - 1])) s--;
  while (e < line.length && ok(line[e])) e++;
  return e > s ? { word: line.slice(s, e), start: s, end: e } : undefined;
};

export const md = (parts: string[]) => ({ kind: 'markdown', value: parts.filter(Boolean).join('\n\n') });

export type Port = { kind: string; optional?: boolean; description?: string };
export type Def = {
  inputs: Record<string, Port>;
  outputs: Record<string, Port>;
  config: Record<string, { kind: string; options?: readonly string[]; default?: unknown; optional?: boolean }>;
  needs: readonly string[];
};

export interface V1Language {
  diagnose(text: string): Promise<Array<Record<string, unknown>>>;
  completion(text: string, pos: Position): Promise<Record<string, unknown> | null>;
  hover(text: string, pos: Position): Promise<Record<string, unknown> | null>;
  symbols(text: string): Array<Record<string, unknown>>;
  definition(text: string, pos: Position, uri: string): Record<string, unknown> | null;
  references(text: string, pos: Position, includeDeclaration: boolean): Range[];
  idAt(text: string, pos: Position): { id: string; range: Range } | undefined;
  formatting(text: string): Array<Record<string, unknown>>;
  codeLenses(text: string, uri: string): Promise<Array<Record<string, unknown>>>;
  /** The nodes and edges of the flow in the shape the VS Code graph view draws; null when the text does not parse. */
  graph(text: string): V1Graph | null;
  /** Quick fixes for the findings in the request, and a format action when the text is not canonical. */
  codeActions(
    text: string,
    uri: string,
    diagnostics: Array<{ range: Range; code?: string; data?: unknown }>,
  ): Array<Record<string, unknown>>;
}

export interface V1Graph {
  name: string;
  nodes: Array<{
    id: string;
    type: string;
    category: 'source' | 'processor' | 'sink';
    layer: number;
    row: number;
    line: number;
    cyclic: boolean;
  }>;
  edges: Array<{ from: string; fromPort: string; to: string; toPort: string }>;
}

/** Edit distance, for naming the node type a mistyped one most likely meant. */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}
