# When the CLA check fails

The `CLA` workflow asks each author to sign [CLA.md](../../CLA.md) once, by commenting a fixed sentence. Signatures are
stored in `signatures/v1/cla.json` on the `cla-signatures` branch. A pull request whose author has not signed gets a
failing `cla` status.

| Symptom | What to do |
| --- | --- |
| The author has not signed | Nothing. The bot already told them what to comment. Point them to it. |
| They signed but the status is still red | Comment `recheck` on the pull request. |
| Another author on a commit has not signed | Every commit author must sign, including co-authors. Ask them to comment, or rewrite the commits. |
| The author contributes for an employer | Send them [CLA-CORPORATE.md](../../CLA-CORPORATE.md). When the signed form arrives, a maintainer records it in the private legal repository and adds the author's account name to the `allowlist` in `.github/workflows/cla.yml`. |
| A bot (Dependabot, GitHub Actions) | These are on the allowlist. If a new bot appears, add it there. |
| The workflow itself fails | Open the run. The usual cause is a token permission or the `cla-signatures` branch being protected. Fix the cause; do not merge around a failed workflow. |

Never edit `cla.json` by hand to mark someone as signed. If a signature has to be removed or corrected, ask the
legal owner first, and keep the history.

The workflow runs only while the repository variable `PRS_OPEN` is `true`.
