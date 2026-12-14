# Reviewing and merging a pull request

## Review checklist

1. **Is it wanted?** For anything beyond a small fix there should be an issue where the approach was agreed. If not,
   say so kindly and start that conversation before reviewing the code. A change to a public contract (flow format,
   `node-api`, `flow-schema`, packs) needs an [RFC](../../RFC-PROCESS.md).
2. **Is it one change?** Ask the author to split unrelated changes. Do not ask for unrelated cleanups to be added.
3. **Tests.** There is a test that fails without the change. Bug fixes include a regression test.
4. **Docs and API.** Behavior changes update the docs. A changed public API includes the `pnpm api:update` diff, and you
   have read that diff.
5. **Changeset.** User-visible changes carry a changeset with the right bump (patch, minor, or major) and a sentence a
   user can read. If users will not notice, add the `no-changeset` label.
6. **Safety.** Read changes to `.github/`, `scripts/release/`, the sandbox, and permission checks line by line. These
   paths are owned by the maintainers on purpose.
7. **Tone of the description.** If an AI tool wrote a substantial part, the author said so. That is fine; hold it to the
   same standard as any other change.

Be specific, say what is good, and separate "must change" from "suggestion". Credit is part of review: see
[GOVERNANCE.md](../../GOVERNANCE.md#credit).

## Pull requests from forks

CI for a first-time contributor waits for approval. Before you click **Approve and run workflows**, skim the diff for
changes to `.github/workflows/`, `package.json` scripts, and `scripts/`, because approved workflows run the pull
request's code on GitHub's runners (without secrets). If anything looks wrong, do not approve; ask in the pull request.

The `Pull request` and `CLA` workflows use `pull_request_target`. They run the base branch's code and never the pull
request's code. Do not change them to check out or run the pull request's code.

## Merging

1. The title is `type: subject` and reads well as a commit message. Edit it yourself if it is close; the description
   becomes the commit body, so trim the checklist if it adds noise.
2. All required checks are green and the branch is up to date. Use **Update branch** if it is behind.
3. One approval from a maintainer who is not the author. Authors cannot approve their own pull requests.
4. Squash and merge. Auto-merge is fine once the approval is in.
5. If the pull request closes an issue, check that the issue closed. Thank the contributor, and for a first
   contribution say what release it will be in.

Do not merge your own pull request without a second maintainer's approval. The admin bypass exists for emergencies
(a broken release, a security fix) and is logged; say why in the pull request.
