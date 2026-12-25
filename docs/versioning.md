# Versioning and releases

All packages follow [Semantic Versioning](https://semver.org). While a package is below 1.0.0, a minor version may
contain a breaking change, and the changelog says so.

## Which packages move together

| Group | Packages | Rule |
|---|---|---|
| Product | `runtime`, `nodes-std`, `host-node`, `toolchain`, `sdk`, `client`, `cli` | One shared version. A change to any of them releases all seven at the same number, and the command line (`initfinity` on npm) carries that number. |
| Format and contract | `fdl`, `catalog`, `flow-schema`, `node-api`, `plugin-sdk` | Each has its own version, because each describes a format or a contract whose stability differs from the product. `fdl` follows the flow format. |

When a package in either group depends on another, the dependent's version range is updated automatically
(Changesets, `updateInternalDependencies`). The VS Code extension is versioned and published separately (see below).

## The VS Code extension

The extension (`packages/vscode`) has its own version and is published to the Visual Studio Marketplace and Open VSX
by the release workflow, after the approval-gated `release` environment. The Marketplace accepts only a plain
`x.y.z` version, so it has no `-rc` suffix. Instead the channel follows the convention VS Code recommends: an odd
minor version (`0.1.x`, `0.3.x`) is a pre-release and an even minor version (`0.2.x`, `1.0.x`) is a release.
`0.1.0` is a pre-release. A tag that does not change the extension's version leaves both registries as they are.
Both registries refuse to publish the same version twice, and neither lets a published version be replaced; a fix
ships as the next patch version.

## What counts as a breaking change

The public API of each library is the set of names its entry points export, recorded in `etc/<package>.api.json`
(see CONTRIBUTING). Removing or changing an exported name, or tightening what it accepts, is breaking. Anything
tagged `@internal` is not part of the contract. For the format packages, a change that makes a file that was valid
invalid is breaking.

## How a change is recorded

1. A pull request that changes what a user or an integrator sees adds a changeset: `pnpm changeset`.
2. To prepare a release, a maintainer runs `pnpm version-packages`. It consumes the changesets, bumps the versions,
   writes each package's `CHANGELOG.md`, and keeps the version the command line reports in sync. Review and merge
   the result like any change.
3. A maintainer pushes the signed tag `v<version>` (the shared product version). The release workflow checks the
   signature against `.github/allowed_signers` and that the tag, `packages/cli/package.json`, and `src/version.ts`
   agree, then builds, signs, and publishes.
4. The GitHub release notes are the changelog sections released since the previous tag, followed by GitHub's list of
   merged pull requests and new contributors. Each package's `CHANGELOG.md` ships in its npm package.

## Supported Node versions

The packages declare `"engines": { "node": ">=22.13" }`, and CI runs every package's tests on Node 22 and 24 on Linux,
macOS, and Windows. When a Node release line reaches end of life, we drop it only in a **minor** release (a patch
never changes what the packages require), and the changelog says so. A Node version that is newly current is added to the
CI matrix before the README names it. `scripts/guards/runtimes.test.mjs` fails if the README, the packages, the CI
matrix, and `.nvmrc` disagree.
