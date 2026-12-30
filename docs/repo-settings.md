# Repository settings

What the `initfinity-io/infy` repository is configured to do, written down so a maintainer can check it or rebuild it.
Contributors do not need this page; [CONTRIBUTING.md](../CONTRIBUTING.md) is for them.

## Merging

| Setting | Value |
| --- | --- |
| Merge methods | Squash only. Merge commits and rebase merges are off. |
| Squash commit title | The pull request title. |
| Squash commit message | The pull request description. |
| Automatically delete head branches | On |
| Allow auto-merge | On |
| Always suggest updating pull request branches | On |

The title becomes the commit message, which is why the `title` check requires `type: subject` (types: `feat`, `fix`,
`docs`, `chore`, `refactor`, `test`, `perf`, `build`, `ci`, `revert`).

## Ruleset `main`

Applies to the default branch.

- Pull request required, with **one approving review**, review from a code owner (see `.github/CODEOWNERS`), stale
  approvals dismissed on a new push, and all review threads resolved.
- Squash is the only allowed merge method. History stays linear. No force pushes, no deletion.
- Branches must be up to date before merging, and these checks must pass:
  - `test (ubuntu-latest, 22)`, `test (ubuntu-latest, 24)`, `test (windows-latest, 22)`, `test (windows-latest, 24)`
  - `vscode-e2e`
  - `title` and `changeset` (from the `Pull request` workflow)
  - `cla` (from the `CLA` workflow)
- Bypass: organization admins, in pull request mode only, so a bypass still goes through a pull request and is logged.

The `test` jobs include lint, formatting, type checks, the API snapshot, export docs, coverage, the API reference, the
public-package guard, and `publint` and `attw` on the packed packages. CodeQL and Scorecard report on their own
schedule; they are not required checks because they do not run on every pull request.

## Ruleset `release-tags`

Applies to tags matching `v*`. Tags can be created only by the `maintainers` team, and can never be moved or deleted. A
`v*` tag starts the release workflow ([release checklist](maintainers/releasing.md)).

## Security

- Private vulnerability reporting: on. Reports arrive as draft advisories ([SECURITY.md](../SECURITY.md)).
- Secret scanning and push protection: on.
- Dependabot alerts and security updates: on. Version updates come from `.github/dependabot.yml`.
- Code scanning (CodeQL): on. Workflow actions are pinned to a commit SHA, and Scorecard tracks that.
- Immutable releases: on, so published release assets cannot be changed.
- Workflow permissions default to read-only; each workflow asks for what it needs.
- Workflows from outside contributors need a maintainer's approval to run.

## Environments, secrets, and variables

| Name | Where | What it is |
| --- | --- | --- |
| `release` environment | Environments | Required reviewers (the `maintainers` team, no self-review). Holds the release secrets; the release jobs use it. |
| `MINISIGN_SECRET_KEY` | `release` environment | Signs `checksums.txt`. npm publishing uses trusted publishing (OIDC), so there is no npm token. |
| Marketplace trusted publishing policy | The `initfinity` publisher, Trusted Publishing tab | Lets the `vscode` job publish to the Visual Studio Marketplace with no secret. It names owner `initfinity-io`, repository `infy`, workflow `release.yml`, and environment `release`. |
| `VSCE_PAT` | `release` environment | Optional. When set it is used instead of the policy, so it works as a fallback. Leave it unset normally. |
| Open VSX trusted publisher | [Settings, Trusted Publishers](https://open-vsx.org/user-settings/trusted-publishers), for `initfinity.initfinity-vscode` | Lets the `vscode` job publish to Open VSX with no secret. It names owner `initfinity-io`, repository `infy`, workflow `release.yml`, and environment `release`. Only an owner of the `initfinity` namespace can add it, and only after a first version is published with a token. |
| `OVSX_PAT` | `release` environment | Optional fallback for Open VSX, like `VSCE_PAT`. Leave it unset normally. |
| `PRS_OPEN` | Repository variable | `true` turns on the CLA workflow. It is `true` now. |

Secret values are never written in the repository. Set them with `gh secret set --env release NAME`.

## Discussions, labels, and milestones

- Discussions: on, with categories Q&A, Ideas, and Show and tell. The issue chooser sends questions there.
- Labels (kept in sync with the table below):

| Label | Used for |
| --- | --- |
| `bug`, `enhancement`, `question`, `documentation` | The kind of issue |
| `needs-triage` | Added to new issues by the forms; removed by a maintainer who has read it |
| `good first issue`, `help wanted` | Invitations. Never closed by the stale workflow |
| `breaking` | Changes a public API or format. Exempt from stale |
| `security` | Security-related. Exempt from stale |
| `dependencies` | Dependabot |
| `pkg: <name>` | Added to pull requests by the path they touch |
| `size/XS` to `size/XL` | Added to pull requests by lines changed (under 10, 50, 250, 1000, more) |
| `no-changeset` | A maintainer adds it to skip the changeset check when users will not notice the change |
| `stale` | Added by the stale workflow |

- Milestones: one per planned release (`v0.1.0-rc.1`, `v0.1.0`, `v1.0.0`).

## Repository details

- Description: "Command line, flow runtime, and libraries for Initfinity: write, check, run, and ship automation flows
  from your terminal or your AI agent."
- Website: https://initfinity.io
- Topics: `cli`, `automation`, `workflow`, `visual-programming`, `ai-agents`, `local-first`, `typescript`, `mcp`
- Pages: built from `pages.yml` and served at `docs.initfinity.io`, with HTTPS enforced.

## Checking for drift

Open Settings and compare against this page, or read the same values from the API:

```sh
gh api repos/initfinity-io/infy --jq '{allow_squash_merge, allow_merge_commit, allow_rebase_merge, delete_branch_on_merge, has_discussions}'
gh api repos/initfinity-io/infy/rulesets --jq '.[].name'
```

If you change a setting, change this page in the same pull request.
