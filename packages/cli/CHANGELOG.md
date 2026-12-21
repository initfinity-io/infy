# @initfinity/cli

## 0.4.0

### Minor Changes

- 9e1552e: `initfinity flows webhook-token status`, `new`, and `revoke` manage the secret infy.run address of a cloud flow. `new` prints the address once, since only a hash is kept, and replaces a live one; it needs the `flows:deploy` scope. `initfinity deploy` now says where the owner approves the bundle. The client gains `getFlowWebhookToken`, `issueFlowWebhookToken`, and `revokeFlowWebhookToken` for `/api/cli/v1/flows/{id}/webhook-token`.

### Patch Changes

- Updated dependencies [9e1552e]
  - @initfinity/client@0.4.0
  - @initfinity/host-node@0.4.0
  - @initfinity/nodes-std@0.4.0
  - @initfinity/runtime@0.4.0
  - @initfinity/toolchain@0.4.0

## 0.3.0

### Minor Changes

- 70b83cd: `initfinity usage` shows how much of your AI allowance is used this month and this week, in percent, on a paid plan. The client's `Usage` type gains an optional `aiAllowance`, which is null on Free. A `fair_use_reached` refusal from the AI route now carries `window` and `resetAt`, which the API document describes.

### Patch Changes

- Updated dependencies [70b83cd]
  - @initfinity/client@0.3.0
  - @initfinity/host-node@0.3.0
  - @initfinity/nodes-std@0.3.0
  - @initfinity/runtime@0.3.0
  - @initfinity/toolchain@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [8fc5244]
  - @initfinity/nodes-std@0.2.0
  - @initfinity/catalog@0.2.0
  - @initfinity/client@0.2.0
  - @initfinity/host-node@0.2.0
  - @initfinity/runtime@0.2.0
  - @initfinity/toolchain@0.2.0

## 0.1.2

### Patch Changes

- Publish every library from the release workflow, so npm trusted publishing is validated for each. No code changes.
- Updated dependencies
  - @initfinity/flow-schema@0.1.1
  - @initfinity/fdl@1.0.1
  - @initfinity/catalog@0.1.1
  - @initfinity/plugin-sdk@0.1.1
  - @initfinity/node-api@0.1.1
  - @initfinity/host-node@0.1.2
  - @initfinity/nodes-std@0.1.2
  - @initfinity/runtime@0.1.2
  - @initfinity/toolchain@0.1.2
  - @initfinity/client@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [94cdcc2]
  - @initfinity/runtime@0.1.1
  - @initfinity/host-node@0.1.1
  - @initfinity/nodes-std@0.1.1
  - @initfinity/toolchain@0.1.1
  - @initfinity/client@0.1.1
