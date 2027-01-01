# Ledger Index (layout v1)

One row per ledger entry with its `[applies-to]` scope tag.

## Gotchas
- `gotcha-a-crew-worker-stays-assigned.md` — [phase 2] — Assigned lasts the whole run; ask hasClaimed
- `gotcha-the-layout-forgets-the-shared-branch.md` — [phase 2] — No finalPr between merge and crew continue
- `gotcha-claim-before-the-folder-moves.md` — [phase 2] — Merge or commit before the claim makes it refuse
- `gotcha-a-tick-after-the-restart-names-the-restart.md` — [phase 3] — HEAD is the restart commit, which no PR head has

## Principles
## Domain
## Decisions
- `decision-ask-about-the-commit-to-send.md` — [phase 1, 2] — "Merged" is asked of a commit, never of a place
- `decision-the-proof-takes-late-ticks.md` — [phase 3, load-bearing] — Commit proves, time decides without proof
- `decision-one-pr-for-restart-and-new-work.md` — [phase 1, 2, 3] — One PR, no release between restart and phase 3
- `decision-pr-open-asks-git.md` — [phase 3, load-bearing] — New is what HEAD has and neither the PR nor main

## Workarounds
