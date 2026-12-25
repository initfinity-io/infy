// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { z } from 'zod/v4';

/** The permission flags of every command that runs flows on this machine. */
export const grantFlags = {
  allowNet: z.array(z.string()).default([]).meta({ description: 'Host a flow may reach (repeatable)' }),
  allowFs: z.array(z.string()).default([]).meta({ description: 'Path a flow may read and write (repeatable)' }),
  allowMcp: z.array(z.string()).default([]).meta({
    description:
      'MCP server a flow may call, by its name in mcpServers (repeatable; a stdio server runs as a program on this machine)',
  }),
  allowLlm: z.boolean().default(false).meta({
    description:
      'Let model nodes without their own key call the platform model: the server named by INFY_LLM_BASE_URL and INFY_LLM_MODEL, else your signed-in account (needs the ai:use scope)',
  }),
};

export const toolPaths = z.array(z.string()).default([]).meta({
  positional: true,
  description: 'Flow files or folders (default: the flows folder of the project, else the working directory)',
});
