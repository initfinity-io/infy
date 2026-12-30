# Release checklist

The mechanics are in [docs/versioning.md](../versioning.md). This is the list to work through.

## Before the tag

- [ ] `main` is green, and every pull request meant for this release is merged.
- [ ] `pnpm version-packages` ran in a pull request: versions bumped, `CHANGELOG.md` files written from the changesets,
      `packages/vscode/package.json` version set deliberately (an odd minor is a pre-release on the Marketplace).
- [ ] That pull request is reviewed and merged like any other.
- [ ] The release notes read well: `pnpm release-notes` prints them. Fix wording in the changesets, not in the release.
- [ ] The milestone for the version has no open items you meant to include.

## The tag

- [ ] From an up-to-date `main`, create a signed tag `v<version>` (the shared product version) and push it. Only
      maintainers can create `v*` tags. The `verify` job refuses a tag that is lightweight or not signed with an SSH
      key listed in `.github/allowed_signers` on `main`, before anything is built:

      ```sh
      git -c gpg.format=ssh -c user.signingkey=~/.ssh/<key>.pub tag -s v<version> -m "v<version>"
      git push origin v<version>
      ```

      To sign every tag without the flags, set `gpg.format ssh`, `user.signingkey`, and `tag.gpgSign true` in your
      checkout. A new maintainer's key is added to `.github/allowed_signers` (`<email> namespaces="git" <key>`) in a
      reviewed pull request, and works for the first tag pushed after it merges.
- [ ] Watch the `Release` workflow. The `release` environment waits for a maintainer's approval; check the artifact list
      and checksums before approving.
- [ ] The `vscode` job packages the extension once, attaches the `.vsix` to the release, and publishes to the
      Marketplace and Open VSX. Open VSX is skipped with a warning until it lists the workflow as a trusted publisher,
      and an "already exists" error is skipped.

## After the tag

- [ ] The GitHub release has binaries, `checksums.txt`, its signature, and notes that name contributors.
- [ ] `npm view initfinity version` shows the new version, with a provenance badge.
- [ ] Run the `MCP Registry` workflow from `main` to list the new version (skip pre-releases). `pnpm version-packages`
      already updated `server.json`.
- [ ] `initfinity self-update` works from the previous version on at least one platform.
- [ ] The extension is live on both registries (or you know why not).
- [ ] The docs site rebuilt at `docs.initfinity.io`.
- [ ] Close the milestone, and thank first-time contributors in the release discussion.

A bad release is never edited in place. Publish a fixed patch version, and deprecate the bad one on npm with a message.
