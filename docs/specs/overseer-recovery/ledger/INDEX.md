# Ledger Index (layout v1)

One row per ledger entry with its `[applies-to]` scope tag.

## Gotchas
- `gotcha-folded-imports.md` — [phase 11] — Check private imports on each resolved edge
- `gotcha-denied-claims.md` — [phase 10, phase 11] — Keep denied writes outstanding through claim release
- `gotcha-delivery-cleanup.md` — [phase 9, phase 10, phase 11] — Keep the assignment through the deletion lease
- `gotcha-branch-sweep.md` — [phase 8, 9, 10, 11] — Check the original branch before resuming an unsent launch
- `gotcha-placement-scan.md` — [phase 7, 8, 9, 10, 11] — Ask for a scan newer than placement
- `gotcha-projected-holds.md` — [phase 6, 7, 11] — Preserve observed holds when projecting a plan
- `gotcha-directed-reads.md` — [phase 6, 11] — Classify a directed plan read before opening crews
- `gotcha-card-reads.md` — [phase 5, 11] — Check indirect card creation dependencies from both readers
- `gotcha-merged-lane-head.md` — [phase 2, 7, 9, 10] — Match a merged lane to its own PR before checking commits
- `gotcha-confirmed-delivery.md` — [phase 4, 6, 9, 10] — Check the published report before delivering a lane
- `gotcha-concurrent-collection.md` — [phase 4, 9, 10] — Start the five-worker proof before admission
## Principles
- `principle-confirmed-transition.md` — [phase 1, 2, 7, 10] — Tie progress to the requested transition
## Domain
## Decisions
- `decision-delivery-order.md` — [phase 2, 5, 6, 7, 8, 9, 10, 11] — Keep separate PRs buildable from their real inputs
- `decision-revision-identity.md` — [phase 3, 4, 10] — Prove the original revision at one accepting commit
- `decision-shared-decisions.md` — [phase 3+] — One owner per decision and effect
## Workarounds
