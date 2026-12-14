## What this changes

<!-- The problem, and how this solves it. Link the issue if there is one ("Fixes #123"). -->

## Checklist

- [ ] The title is `type: subject` (for example `fix(cli): report the missing file`). We squash merge, and the title becomes the commit message.
- [ ] Tests cover the change, and fail without it. `pnpm test` passes.
- [ ] Docs are updated if behavior changed.
- [ ] I added a changeset with `pnpm changeset` if users will notice the change.
- [ ] If I changed a public API, I ran `pnpm api:update` and committed the diff.
- [ ] If an AI tool generated a substantial part of this change, I said so above.

Security problem? Do not post it here; see [SECURITY.md](../SECURITY.md).
