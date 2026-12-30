// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import type { Flow, FlowNode } from '@initfinity/flow-schema';
import type { Registry } from '@initfinity/runtime';
import { msg } from './run-messages.js';

/** The code of a node that reaches the network at a host its flow does not declare. Such a node always fails when it runs. */
export const HOST_NOT_DECLARED = 'host-not-declared';

/** The host of an address, or undefined when it is not one. */
export const hostOf = (url: string): string | undefined => {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
};

/** The FDL field that lets a node reach these hosts, ready to paste. */
export const needsNet = (hosts: readonly string[]): string => `$needs=\`${JSON.stringify({ net: hosts })}\``;

/** The host of the address typed into a node, when there is one. */
export const typedHost = (n: Pick<FlowNode, 'config'>): string | undefined =>
  typeof n.config?.url === 'string' && n.config.url ? hostOf(n.config.url) : undefined;

const covers = (pattern: string, host: string): boolean => {
  const p = pattern.toLowerCase();
  return p.startsWith('*.') ? host.endsWith(p.slice(1)) && host.length > p.length - 1 : p === host;
};

/** Nodes that would be refused when they run, because the flow does not declare a host they reach. `path` points into the flow. */
export function undeclaredHosts(
  flow: Flow,
  registry: Pick<Registry, 'resolve'>,
  fixed: Readonly<Record<string, readonly string[]>>,
): Array<{ node: string; path: string; message: string }> {
  return flow.nodes.flatMap((n, i) => {
    // A model node with its own key declares its endpoint itself; without one it uses the platform model.
    if (n.type === 'std.llm' || !registry.resolve(n.type)?.manifest.needs?.includes('net')) return [];
    const declared = n.needs?.net ?? [];
    const host = typedHost(n);
    const wanted = fixed[n.type] ?? (host ? [host] : undefined);
    const missing = wanted?.filter((h) => !declared.some((p) => covers(p, h)));
    // With the address in a credential or on an edge, only a node that declares nothing is sure to fail.
    if (missing ? missing.length === 0 : declared.length > 0) return [];
    const message = wanted
      ? msg('host.notDeclared', {
          node: n.id,
          hosts: wanted.join(', '),
          needs: needsNet([...declared, ...(missing ?? [])]),
        })
      : msg('gen.noHost', { node: n.id });
    return [{ node: n.id, path: `/nodes/${i}`, message }];
  });
}
