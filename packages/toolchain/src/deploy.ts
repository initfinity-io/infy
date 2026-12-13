// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import type { Diagnostic } from '@initfinity/flow-schema';
import { hashJson, type Registry } from '@initfinity/runtime';
import { type Bundle, bundleFiles, verifyBundle } from './bundle.js';

/** What `infy deploy` sends: `bundle.json`, each pack by hash, and each pack's countersignature. */
export type Upload = Map<string, Uint8Array | string>;

/**
 * What a deploy target answers: whether it accepted the upload, the diagnostics, and the approval and trigger state
 * on the hosted side.
 */
export interface Receipt {
  accepted: boolean;
  diagnostics: Diagnostic[];
  bundleHash?: string;
  /** Local approvals do not carry over: the hosted owner approves, pinned to the bundle hash. */
  awaitingOwnerApproval?: boolean;
  approvalPinnedTo?: string;
  /** Triggers attach only after the declaration is approved. */
  triggersAttached?: boolean;
}

/** Where `deploy` sends an upload. A target receives it and returns a receipt. */
export interface DeployTarget {
  receive(upload: Upload): Promise<Receipt>;
}

const err = (code: string, slug: string, message: string, path?: string): Diagnostic => ({
  code,
  slug,
  severity: 'error',
  message,
  ...(path ? { path } : {}),
});
/**
 * The path of a pack's countersignature in an upload, derived from the pack hash.
 * @internal
 */
export const sigPath = (hash: string): string => `packs/${hash.replace(':', '-')}.sig`;

/** `infy deploy`: refuse what must not ship, then upload the bundle exactly as built. Nothing is rewritten. */
export async function deploy(o: {
  bundle: Bundle;
  packBytes: Record<string, Uint8Array>;
  countersignatures?: Record<string, string>;
  inlineDev?: string[];
  target: DeployTarget;
}): Promise<Receipt> {
  if (o.inlineDev && o.inlineDev.length > 0) {
    return {
      accepted: false,
      diagnostics: o.inlineDev.map((n) =>
        err('IF5302', 'inline-dev-refused', `Pack ${n} was opted into inline with --inline and cannot be deployed.`),
      ),
    };
  }
  const files = bundleFiles(o.bundle, o.packBytes);
  for (const [hash, sig] of Object.entries(o.countersignatures ?? {})) files.set(sigPath(hash), sig);
  return o.target.receive(files);
}

const isBundle = (v: unknown): v is Bundle =>
  typeof v === 'object' &&
  v !== null &&
  'packs' in v &&
  Array.isArray(v.packs) &&
  v.packs.every((p: unknown) => typeof p === 'object' && p !== null && 'hash' in p && typeof p.hash === 'string');

/**
 * The hosted side's checks as open code, with an in-memory approval step. `countersign` computes the signature a
 * pack hash must carry; the real service supplies its own.
 */
export function verifierTarget(o: {
  registry: Registry;
  countersign: (hash: string) => string;
  lock?: { [name: string]: string };
  builtin?: (name: string) => boolean;
}): DeployTarget & { approve(bundleHash: string): boolean; attached(bundleHash: string): boolean } {
  const approved = new Set<string>();
  return {
    async receive(upload) {
      const raw = upload.get('bundle.json');
      if (typeof raw !== 'string')
        return {
          accepted: false,
          diagnostics: [err('IF5301', 'bundle-hash-mismatch', 'The upload has no bundle.json.')],
        };
      let bundle: Bundle;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (!isBundle(parsed)) throw new Error('not a bundle');
        bundle = parsed;
      } catch {
        return {
          accepted: false,
          diagnostics: [err('IF5301', 'bundle-hash-mismatch', 'bundle.json is not a bundle.')],
        };
      }
      const bytes: Record<string, Uint8Array> = {};
      for (const p of bundle.packs) {
        const b = upload.get(`packs/${p.hash.replace(':', '-')}`);
        if (b instanceof Uint8Array) bytes[p.hash] = b;
      }
      const diagnostics = verifyBundle(bundle, bytes, o.registry, {
        ...(o.lock ? { lock: o.lock } : {}),
        ...(o.builtin ? { builtin: o.builtin } : {}),
      });
      for (const p of bundle.packs)
        if (!o.builtin?.(p.name) && upload.get(sigPath(p.hash)) !== o.countersign(p.hash))
          diagnostics.push(
            err('IF5301', 'bundle-hash-mismatch', `Pack ${p.name} has a bad countersignature.`, `/packs/${p.name}`),
          );
      if (diagnostics.length > 0) return { accepted: false, diagnostics };
      const bundleHash = hashJson(bundle);
      return {
        accepted: true,
        diagnostics: [],
        bundleHash,
        awaitingOwnerApproval: !approved.has(bundleHash),
        approvalPinnedTo: bundleHash,
        triggersAttached: approved.has(bundleHash),
      };
    },
    approve: (h) => {
      approved.add(h);
      return true;
    },
    attached: (h) => approved.has(h),
  };
}
