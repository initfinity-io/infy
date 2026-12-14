# Triage

New issues arrive with `needs-triage`. Once a week, two maintainers (the rota is in the maintainers' channel) work
through the queue.

## Weekly pass

1. Open `is:open label:needs-triage`, oldest first.
2. For each issue, in a few minutes:
   - **Reproducible bug:** keep `bug`, add `pkg: <name>`, remove `needs-triage`, and say what you saw.
   - **Needs information:** ask for the missing detail (version, OS, a minimal `.fdl` file) and leave `needs-triage` on.
   - **Question:** move it to Discussions (**Convert to discussion**) with a link to the docs if one answers it.
   - **Feature request:** keep `enhancement` if it fits the [roadmap](../../ROADMAP.md) and say so honestly if it does
     not. Contract changes go to an RFC.
   - **Duplicate:** link the original, close, and thank them.
   - **Security:** do not discuss it in public. Move it to a private advisory and add `security`.
3. Mark accepted, self-contained work `good first issue` or `help wanted`, with a sentence on where to start.
4. Open `is:pr is:open review:none`, and make sure each pull request has a reviewer assigned and a first reply within
   five business days.

## Good first issues

A good first issue is small, self-contained, and understood: the issue says which file to start in, what done looks
like, and which test to add. Before labeling, check that it needs no design decision and no change to a public
contract. When someone says they want it, assign it to them and reply with the setup path (`pnpm bootstrap`, then
[CONTRIBUTING.md](../../CONTRIBUTING.md)). If a week passes with no sign of work, ask kindly whether they are still
on it, and unassign after two weeks so someone else can take it. Review these pull requests first, and say what is
good before what to change.

## Stale

The `Stale` workflow adds `stale` after 60 days of silence and closes after 30 more. It skips `security`,
`help wanted`, `good first issue`, `needs-triage`, `breaking`, assigned issues, and anything on a milestone. A
reply from anyone removes `stale`. When you close something by hand, say why.

## Labels

The full list is in [repo-settings.md](../repo-settings.md#discussions-labels-and-milestones).
