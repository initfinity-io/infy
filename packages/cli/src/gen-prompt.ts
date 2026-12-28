// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { FLOW_FDL_PROMPT_SYNTAX } from '@initfinity/fdl';
import type { Registry } from '@initfinity/runtime';
import type { V1Diagnostic } from './check-v1.js';

interface Port {
  kind: string;
  optional?: boolean;
}
interface Field extends Port {
  options?: readonly string[];
  default?: unknown;
}

/** Left out of the node list: they hold a whole flow inside a field, or need a server only the user can name. */
const LEFT_OUT = new Set(['std.subflow', 'std.map', 'std.mcp.call', 'std.remote.call']);

const ports = (p: Record<string, Port>): string =>
  Object.entries(p)
    .map(([id, t]) => `${id}${t.optional ? '?' : ''}:${t.kind}`)
    .join(', ') || '-';

const field = ([key, f]: [string, Field]): string =>
  `${key}${f.optional ? '?' : ''}:${f.options ? f.options.join('|') : f.kind}${f.default === undefined ? '' : `=${JSON.stringify(f.default)}`}`;

/** One line per standard node, read from the registry `check` compiles against, so the two cannot disagree. */
export function nodeList(registry: Registry): string {
  return [...(registry.keys?.() ?? [])]
    .filter((type) => !LEFT_OUT.has(type))
    .sort()
    .flatMap((type) => {
      const m = registry.resolve(type)?.manifest;
      if (!m) return [];
      const config = Object.entries((m.config ?? {}) as Record<string, Field>);
      return [
        `${type} | in ${ports(m.inputs as Record<string, Port>)} | out ${ports(m.outputs as Record<string, Port>)}${config.length ? ` | ${config.map(field).join('; ')}` : ''}`,
      ];
    })
    .join('\n');
}

/** Examples made only of standard nodes, because the shared ones use display nodes that exist only in the web editor. */
export const GEN_EXAMPLES: ReadonlyArray<{ request: string; fdl: string }> = [
  {
    request: 'Say whether a number is above 10',
    fdl: `#fdl 1
flow "Above Ten"
input n=\`{"type":"number","required":true}\`
output message=\`{"type":"string"}\`
limit(std.const) value=10
cmp(std.compare) operator=">"
gate(std.if) op=truthy
yes(std.text.template) template="above"
no(std.text.template) template="not above"
pick(std.first)

$input.n -> cmp.a
limit.out -> cmp.b
cmp.result -> gate.in
gate.then -> yes.values
gate.else -> no.values
yes.out -> pick.items
no.out -> pick.items
pick.out -> $output.message`,
  },
  {
    request: 'Fetch a todo and log its title, or log that it failed',
    fdl: `#fdl 1
flow "Fetch Todo"
fetch(std.http) url="https://jsonplaceholder.typicode.com/todos/1" method=GET
title(std.json.path) path=title
shown(std.log) prefix="title"
failed(std.log) level=error prefix="request failed"

fetch.json -> title.in
title.out -> shown.in
fetch.error -error-> failed.in`,
  },
  {
    request: 'Double 21 with code',
    fdl: `#fdl 1
flow "Double"
output result=\`{"type":"number"}\`
n(std.const) value=21
double(std.code) inputs=\`["x:number"]\` outputs=\`["y:number"]\` source=\`return { y: inputs.x * 2 };\`

n.out -> double.x
double.y -> $output.result`,
  },
];

/** The standing instructions for writing a flow. */
export function genSystemPrompt(registry: Registry): string {
  return `You write automation flows for the Initfinity command line in FDL, a small text format.

Answer with one or two sentences saying what the flow does, then the complete flow between <fdl> and </fdl>. Write the tags once, and no code fence.

## Rules
- Use only the node types listed under Nodes, with their exact ids, port names, and field names. Other types, such as \`app.*\`, do not exist here.
- When no listed node fits, use \`std.code\` with a short script.
- Use the fewest nodes that do what was asked. Every node must be connected.
- A field holds a fixed value. A value that changes while the flow runs travels along an edge.
- When the request names a value to be given later, declare it as a flow input. When it names fixed values, use \`std.const\`.
- When the flow computes a result, send it to a flow output so the person can see it.
- Never write a password, token, or key in a field. A \`credential\` field takes the name of a stored credential.
- If something needed is not stated, such as an address, use an obvious placeholder and say so in your sentences.

${FLOW_FDL_PROMPT_SYNTAX}

## Nodes
Each line is: type | in ports | out ports | fields. A \`?\` means optional, \`a|b\` lists the values allowed, and \`=\` gives the default. Every node also has an \`error\` output for error edges.
${nodeList(registry)}

Notes:
- \`std.code\` reads \`inputs.<name>\` and returns an object keyed by output name. Its \`inputs\` and \`outputs\` fields declare ports as \`["name:kind"]\`. Do not name one \`in\` or \`out\`. The kinds are any, string, number, boolean, object, array, and json.
- An input port of kind \`array\` collects one value per edge into a list. To pass a value that is already a list into \`std.code\`, declare that input as \`json\`, not \`array\`.
- \`std.const\` with an edge into \`in\` sends that value on instead of its own. For a fixed text on one branch, use \`std.text.template\`, as in the first example.
- \`std.if\` sends its input to \`then\` or \`else\`; the other branch does not run. Join two branches with \`std.first\`.
- \`std.switch\` has one output port per rule name, plus \`fallback\`.
- \`std.json.path\` takes a path such as \`user.items[0].id\`, with no leading \`$\`.
- \`std.text.template\` fills \`{{name}}\` from the object on its input.

## Examples
${GEN_EXAMPLES.map((e) => `Request: ${e.request}\n<fdl>\n${e.fdl}\n</fdl>`).join('\n\n')}`;
}

const MAX_LISTED = 20;

/** Asks for a corrected flow, quoting what `check` found. */
export function genRepairPrompt(errors: readonly V1Diagnostic[]): string {
  const lines = errors.slice(0, MAX_LISTED).map((d) => {
    const fix = d.fixes?.[0]?.title;
    return `- line ${d.line}${d.nodeId ? `, node ${d.nodeId}` : ''}: ${d.message} (${d.code})${fix ? ` Possible fix: ${fix}.` : ''}`;
  });
  if (errors.length > MAX_LISTED) lines.push(`- and ${errors.length - MAX_LISTED} more`);
  return `\`infy check\` rejected that flow:\n${lines.join('\n')}\n\nCorrect these problems and leave the rest as it was. Send the whole flow again between <fdl> and </fdl>.`;
}
