// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

import { needsNet } from './host-needs.js';

/** How the command line grants each permission the runtime can ask for. The runtime names the permission; each host says how to grant it. */
const FLAGS: { [grant: string]: string } = {
  net: '--allow-net <host>',
  fs: '--allow-fs <path>',
  env: '--allow-env',
  exec: '--allow-mcp <server> (for a stdio MCP server)',
  code: '--allow-code',
  'cap:llm': '--allow-llm',
  'cap:mcp': '--allow-mcp <server>',
  'cap:table': '--allow-fs <path>',
  secrets: 'an INFY_CRED_<NAME> environment variable per credential',
};

const UNDECLARED = /^The flow does not declare network access to (\S+)\.$/;

/** For a host the flow itself leaves out, the line that declares it. No flag can allow such a host. */
export function withDeclareHint(message: string, node: string): string {
  const host = UNDECLARED.exec(message)?.[1];
  return host ? `${message} Add the host to $needs on node "${node}", as in ${needsNet([host])}.` : message;
}

/** The message with the flag that would allow it, when the CLI has one. */
export function withGrantHint(message: string, grant: unknown): string {
  const flag = typeof grant === 'string' ? FLAGS[grant] : undefined;
  return flag ? `${message} Allow it with ${flag}.` : message;
}
