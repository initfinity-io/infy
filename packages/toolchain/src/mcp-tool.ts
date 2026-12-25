// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Diagnostic, Flow } from '@initfinity/flow-schema';
import { hashJson } from '@initfinity/runtime';
import { contractOf } from './contract.js';

/** An MCP tool definition: a name, a title, a description, and input and output schemas. */
export interface McpTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
}

const NAME_LENGTH = 64;
const DESCRIPTION_LENGTH = 1000;

/** The tool name for a flow id: lowercase letters, digits, and underscores, which every client accepts. */
const toolName = (id: string): string =>
  id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, NAME_LENGTH)
    .replace(/^_+|_+$/g, '') || `flow_${hashJson(id).slice(-12)}`;

/** One port as a property. `required: true` on a port marks the port itself; a list there belongs to an object schema. */
const property = (schema: unknown): Record<string, unknown> => {
  if (schema === false) return { not: {} };
  if (typeof schema !== 'object' || schema === null) return {};
  const { required, ...rest } = schema as Record<string, unknown>;
  return Array.isArray(required) ? { ...rest, required } : rest;
};

const objectSchema = (props: Record<string, unknown>): Record<string, unknown> => {
  const required = Object.entries(props)
    .filter(([, v]) => (v as { required?: unknown } | null)?.required === true)
    .map(([k]) => k)
    .sort();
  return {
    type: 'object',
    properties: Object.fromEntries(Object.entries(props).map(([k, v]) => [k, property(v)])),
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  };
};

/**
 * The MCP tool for a flow, built from the same contract as `check --against` and the bundle. The name comes from the
 * flow id, the title from its name, and the description from its description, or its name when it has none.
 * A flow with no declared inputs and outputs is untyped and cannot be served.
 */
export function mcpToolOf(flow: Flow): { tool?: McpTool; diagnostics: Diagnostic[] } {
  const c = contractOf(flow);
  if (!c.inputs && !c.outputs) {
    return {
      diagnostics: [
        {
          code: 'IF1407',
          slug: 'flow-untyped',
          severity: 'error',
          message: `Flow ${flow.id} declares no inputs or outputs, so it cannot be served as an MCP tool. Declare both in the flow.`,
          path: '/inputs',
        },
      ],
    };
  }
  const description = flow.description?.trim() || flow.name;
  return {
    tool: {
      name: toolName(flow.id),
      ...(flow.name ? { title: flow.name } : {}),
      ...(description ? { description: [...description].slice(0, DESCRIPTION_LENGTH).join('') } : {}),
      inputSchema: objectSchema(c.inputs ?? {}),
      outputSchema: objectSchema(c.outputs ?? {}),
    },
    diagnostics: [],
  };
}
