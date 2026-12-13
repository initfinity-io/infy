// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC

export { type Access, createAccess } from './access.js';
export { isBlockedAddress, isIpLiteral } from './address.js';
export { type Approval, type ApprovalCheck, approvalFor, checkApproval } from './approval.js';
export {
  assertCredentialHost,
  type CredentialStore,
  hostMatches,
  KNOWN_CREDENTIAL_HOSTS,
  resolveCredential,
} from './credentials.js';
export {
  createEgress,
  type EgressOptions,
  type EgressRequest,
  type EgressResponse,
  type EgressTransport,
} from './egress.js';
export { CapError } from './errors.js';
