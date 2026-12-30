# Contributing to the Initfinity CLI

Thanks for using the Initfinity command line, flow engine, libraries, and VS Code extension.

Pull requests are open, and welcome. The project is run by the [maintainers](GOVERNANCE.md); the [roadmap](ROADMAP.md) says where it is going.

## What helps most today

- **Bug reports.** Open an issue with the version (`initfinity --version`), your OS, the command you ran and the output. A minimal `.fdl` file that reproduces the problem is ideal.
- **Feature requests.** Tell us the problem you are trying to solve before the solution you have in mind.
- **Questions and ideas.** Ask in [Discussions](https://github.com/initfinity-io/infy/discussions), or open an issue.
- **Security issues.** Do not open a public issue. See [SECURITY.md](SECURITY.md).

## Pull requests

For anything larger than a small fix, open an issue first so we can agree on the approach before you write the code. Changes to a public contract (the flow format, `node-api`, `flow-schema`, packs) need an [RFC](RFC-PROCESS.md).

1. Fork the repository and branch from `main`.
2. Set up and make the change, with tests (see [Building locally](#building-locally)).
3. Run the checks below, plus `pnpm guard:public`. If you changed a public API, run `pnpm api:update` and commit the diff.
4. Add a changeset if users will notice the change (see [Changesets](#changesets)).
5. Open the pull request with a short title in the form `fix: ...` or `feat: ...`. We squash merge, and the title becomes the commit message. The template asks for what changed and why.
6. A maintainer reviews it. We aim to respond within five business days (see [GOVERNANCE.md](GOVERNANCE.md)). Push fixes to the same branch; there is no need to squash yourself.

What makes a pull request easy to merge: one change, a clear description, tests that fail without the change, no unrelated formatting, and docs updated when behavior changes. The hosted service and the web app are not developed in this repository; for those, see [SUPPORT.md](SUPPORT.md).

### Contributor license agreement

Every contributor agrees to the [CLA](CLA.md) once. A bot comments on your first pull request; reply with "I have read the CLA Document and I hereby sign the CLA" and the check turns green. Signatures are recorded on the `cla-signatures` branch.

In short: you keep the copyright in your work, and you license it to Magos Holdings, including the right to offer it under other terms. In return, anything of yours that we ship stays publicly available under the license it was contributed under. The agreement itself is what counts.

Before you sign:

- **Age.** If you are under 18, or under the age of majority where you live, a parent or guardian needs to write to legal@initfinity.io first.
- **Your employer.** If your employer has rights in what you write, get its permission, or ask it to sign the [corporate agreement](CLA-CORPORATE.md).
- **AI tools.** They are welcome. If one generated a substantial part of your change, say so in the pull request, and review it as carefully as your own code.

### Code in issues and discussions

We only use code from people who have signed the CLA. If you post a fix in an issue, we may ask you to open a pull request with it. Otherwise we will write our own.

## Licensing of what is here

Each package carries its own `LICENSE` and `NOTICE`. Most are under the [Apache License 2.0](LICENSE); the runtime, Node host, standard nodes and toolchain are under the Functional Source License (FSL-1.1-ALv2), and the catalog data under the Initfinity Catalog Data License. Those licenses cover the code and data in this repository only. They do not cover the hosted Initfinity service, which is governed by the [Terms of Service](https://initfinity.io/terms), and they do not grant any right to the Initfinity name or logo (see below).

## Names and logos

"Initfinity" is a trademark of Magos Holdings, LLC. You may refer to the project by name to describe it factually. Please do not use the names or logos in a way that suggests your project or product is made, endorsed or sponsored by Initfinity. The full rules are in [TRADEMARK.md](TRADEMARK.md).

## Building locally

You need Node.js 22.13 or later (`.nvmrc` says 24, which is what we recommend) and pnpm; `corepack enable` installs the pnpm version the repository pins. Or open the repository in a dev container or a Codespace, which does all of this for you.

From a clone of this repository, one command installs, builds, and tests:

```sh
pnpm bootstrap
```

That runs `pnpm install --frozen-lockfile && pnpm build && pnpm test`. The checks you run before a pull request, one at a time:

```sh
pnpm install
pnpm build
pnpm check-types
pnpm lint
pnpm format:check   # or `pnpm format` to fix
pnpm test
```

## Changesets

Add a changeset to every pull request that changes what a user or an integrator sees (`pnpm changeset`, then commit the file it writes to `.changeset/`). Pick the packages, the bump (patch, minor, or major), and write one or two sentences for the release notes; they are published as written. Pure refactors, tests, and documentation do not need one. A check on the pull request fails when package source changed without a changeset (a pull request that already ran `pnpm version-packages` passes with its changelog entry); if you think none is needed, say so and a maintainer will add the `no-changeset` label. Which packages version together is in [docs/versioning.md](docs/versioning.md). Releases are prepared and tagged by the maintainers, who run `pnpm version-packages`.

## Writing style

Text, comments, and messages use U.S. spelling and the Oxford comma, and avoid a short list of overused words. See [docs/STYLE.md](docs/STYLE.md).

## Conduct

Be kind and assume good faith. Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Reviews and credit

Merged pull requests are listed in the release notes, and first-time contributors are named. If we use a fix you described in an issue, we credit you in the commit with your agreement.

## Other requirements

Every file needs a license and a copyright holder, in the form the [REUSE](https://reuse.software) specification defines. Source files carry an SPDX header; files that cannot (JSON, lock files, data) are covered by `REUSE.toml`, which also says which packages are Apache-2.0, which are FSL-1.1-ALv2, and which file is the catalog data. CI runs `reuse lint`; to run it locally, use `uvx reuse lint`.

Changes to public contracts follow the [RFC process](RFC-PROCESS.md). The public API of each library is recorded in `etc/<package>.api.json`: every name an entry point exports, with its declaration. `pnpm api:check` (run in CI) fails when a change alters it; after `pnpm build`, run `pnpm api:update`, review the diff, and commit it with the change. An export that is not meant for consumers is tagged `@internal` in its doc comment and left out of the snapshot. See also the [license pledge](LICENSE-PLEDGE.md) and [abuse policy](ABUSE-POLICY.md).

Maintainers: see the [maintainer guide](docs/maintainers/README.md) and [repo-settings.md](docs/repo-settings.md).
