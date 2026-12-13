# Governance

Initfinity's command line, flow runtime, and libraries are developed in the open in this repository. This document says who decides what, and how.

## Maintainers

The maintainers are the members of the [`@initfinity-io/maintainers`](https://github.com/orgs/initfinity-io/teams/maintainers) team. They review and merge pull requests, triage issues, cut releases, and own the contracts listed in the [RFC process](RFC-PROCESS.md). [CODEOWNERS](.github/CODEOWNERS) routes every change to them. Magos Holdings, LLC owns the project and its [trademarks](TRADEMARK.md); Universal Syntax, LLC operates the hosted service.

## How decisions are made

- **Everyday changes** (fixes, features inside an existing contract, documentation) are decided in the pull request. One maintainer's approval is required, and the author cannot approve their own change. A maintainer merges with a squash, so the pull request title becomes the commit message.
- **Contracts** (the flow format, `@initfinity/node-api`, `@initfinity/flow-schema`, the pack format and registry protocol, the diagnostic code registry, and the [license pledge](LICENSE-PLEDGE.md)) change through an [RFC](RFC-PROCESS.md), with a public comment period.
- **Disagreement.** We look for agreement in the discussion first. If there is none, the maintainers decide and write the reason in the pull request or issue. Someone who disagrees may ask for the decision to be reconsidered with new information, and the maintainers will answer.
- **Out of scope.** The hosted service (accounts, billing, hosted flows) and the web app are not developed here. We will say so and point to [SUPPORT.md](SUPPORT.md).

## Review expectations

These are goals for a small team, not guarantees.

| What | Target |
|---|---|
| First response to a new pull request or issue | 5 business days |
| Security report acknowledgment | 3 business days (see [SECURITY.md](SECURITY.md)) |
| Decision on an RFC | 14 days after its comment period closes |

A pull request that goes quiet for 30 days after a review may be closed with a note; it can always be reopened. We do not auto-close issues that are waiting on us.

A reviewer checks that the change does what it says, has tests, keeps the public API snapshot (`etc/*.api.json`) and documentation in step, carries a changeset when users will notice it, and follows [the style guide](docs/STYLE.md). We would rather ask for a change than rewrite someone's work.

## Becoming a maintainer

Maintainers invite contributors who have made sustained, good-quality contributions (code, review, triage, or documentation) over several months and who show good judgment and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Any maintainer can propose a name; the existing maintainers agree by consensus. A new maintainer signs the [CLA](CLA.md) (or has the equivalent assignment to Magos Holdings, LLC) before they receive write access. A maintainer who has been inactive for six months, or who asks to step down, moves to emeritus and loses write access; they are welcome back.

## Conduct reports and disputes

Report a conduct problem privately to the address in the [Code of Conduct](CODE_OF_CONDUCT.md). The maintainers who are not involved review it, and the Code of Conduct describes what can follow. Reports about a maintainer go to the other maintainers, and if all of them are involved, to Magos Holdings, LLC. Security problems go through [SECURITY.md](SECURITY.md), not here.

## Credit

Release notes list the merged pull requests and name each first-time contributor. When we use a fix that someone described in an issue, the commit credits the reporter with a `Reported-by` line, if they agree. Maintainers keep contribution history in git, not in a separate file.

## Roadmap and changes to this document

The direction is in [ROADMAP.md](ROADMAP.md). Changes to this document go through a pull request and are announced in the release notes.
