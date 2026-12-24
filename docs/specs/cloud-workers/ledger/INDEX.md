# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per ledger entry with its
`[applies-to]` scope tag. See `SKILL.md` for entry format and filtering rules.

## Gotchas

## Principles

## Domain

## Decisions
- `decision-off-unless-asked.md` — [general, load-bearing] — opt-in only; prove the normal path never touches the cloud
- `decision-one-id-for-worker-and-claim.md` — [phase 1, 4, 4a, 5, load-bearing] — two ids free a phase that still runs
- `decision-only-we-end-a-cloud-worker.md` — [phase 1, 4, 4a, 5, load-bearing] — one lifecycle; "done" and late pushes end nothing

## Workarounds
