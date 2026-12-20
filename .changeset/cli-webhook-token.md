---
'@initfinity/cli': minor
'@initfinity/client': minor
---

`initfinity flows webhook-token status`, `new`, and `revoke` manage the secret infy.run address of a cloud flow. `new` prints the address once, since only a hash is kept, and replaces a live one; it needs the `flows:deploy` scope. `initfinity deploy` now says where the owner approves the bundle. The client gains `getFlowWebhookToken`, `issueFlowWebhookToken`, and `revokeFlowWebhookToken` for `/api/cli/v1/flows/{id}/webhook-token`.
