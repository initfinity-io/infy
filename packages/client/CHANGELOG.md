# @initfinity/client

## 0.10.1

No changes in this release.

## 0.10.0

No changes in this release.

## 0.9.0

No changes in this release.

## 0.8.1

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.1

No changes in this release.

## 0.6.0

### Minor Changes

- bb1715a: Node.js 22.13 is now the oldest supported version, up from 22.0. It is the first Node 22 release where the built-in SQLite works without a flag. Node 24 and the standalone binaries are not affected.

## 0.5.0

No changes in this release.

## 0.4.0

### Minor Changes

- 9e1552e: `initfinity flows webhook-token status`, `new`, and `revoke` manage the secret infy.run address of a cloud flow. `new` prints the address once, since only a hash is kept, and replaces a live one; it needs the `flows:deploy` scope. `initfinity deploy` now says where the owner approves the bundle. The client gains `getFlowWebhookToken`, `issueFlowWebhookToken`, and `revokeFlowWebhookToken` for `/api/cli/v1/flows/{id}/webhook-token`.

## 0.3.0

### Minor Changes

- 70b83cd: `initfinity usage` shows how much of your AI allowance is used this month and this week, in percent, on a paid plan. The client's `Usage` type gains an optional `aiAllowance`, which is null on Free. A `fair_use_reached` refusal from the AI route now carries `window` and `resetAt`, which the API document describes.

## 0.2.0

No changes in this release.

## 0.1.2

No changes in this release.

## 0.1.1

No changes in this release.
