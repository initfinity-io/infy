// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { FLOW_FDL_PROMPT_SYNTAX, type FlowFdlExample } from '@initfinity/fdl';

/**
 * The shared text writes a backtick inside a code span as \` , which agents copied into files, where it is wrong. This
 * shows the real characters, in a span with two backticks around it as Markdown expects.
 */
const plainBackticks = (markdown: string): string =>
  markdown.replace(/`((?:[^`\\]|\\.)*)`/g, (span, code: string) =>
    code.includes('\\`') ? `\`\` ${code.replaceAll('\\`', '`')} \`\`` : span,
  );

/**
 * The FDL syntax and examples this command teaches (the `fdl` documentation page, the agent skill, and the MCP syntax
 * resource). The shared set in `@initfinity/fdl` also serves the web app and uses `app.*` nodes, which do not exist
 * here, so an agent that copied one got IF1001. `fdl-guide.test.ts` runs every example.
 */
export const FDL_SYNTAX = `${plainBackticks(FLOW_FDL_PROMPT_SYNTAX.replace('`app.text`', '`std.http`'))}
- Permissions: a node that calls the network must declare its hosts: \`\` get(std.http) url="https://api.example.com/v1" $needs=\`{"net":["api.example.com"]}\` \`\`. The person running the flow must allow the same host with \`--allow-net api.example.com\`; without both, the run is refused`;

/** Worked examples made only of standard nodes. The first one is also the example in the agent skill. */
export const FDL_EXAMPLES: readonly FlowFdlExample[] = [
  {
    id: 'branch',
    title: 'Branching on a comparison',
    fdl: `#fdl 1
flow "Compare Numbers"
output high=\`{"type":"string"}\`
output low=\`{"type":"string"}\`
a(std.const) value=10
b(std.const) value=5
cmp(std.compare) operator=">"
branch(std.if)
yes(std.text.template) template="A is greater"
no(std.text.template) template="Not greater"

a.out -> cmp.a
b.out -> cmp.b
cmp.result -> branch.in
branch.then -> yes.values
branch.else -> no.values
yes.out -> $output.high
no.out -> $output.low`,
  },
  {
    id: 'http',
    title: 'HTTP fetch with error handling',
    fdl: `#fdl 1
flow "Fetch API"
output title=\`{"type":"string"}\`
fetch(std.http) url="https://jsonplaceholder.typicode.com/todos/1" method=GET $needs=\`{"net":["jsonplaceholder.typicode.com"]}\`
title(std.json.path) path=title
failed(std.log) level=error prefix="Request failed:"

fetch.json -> title.in
title.out -> $output.title
fetch.error -error-> failed.in`,
  },
  {
    id: 'code',
    title: 'A code node with typed ports',
    fdl: `#fdl 1
flow "Double It"
input x=\`{"type":"number","default":21}\`
output y=\`{"type":"number"}\`
double(std.code) inputs=\`["x:number"]\` outputs=\`["y:number"]\` source=\`return { y: inputs.x * 2 };\`

$input.x -> double.x
double.y -> $output.y`,
  },
  {
    id: 'interval',
    title: 'A timer that ticks',
    fdl: `#fdl 1
flow "Ticker"
tick(std.interval) interval=1000 count=3
log(std.log) prefix="tick"

tick.index -> log.in`,
  },
];
