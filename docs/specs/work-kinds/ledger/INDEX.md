# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per ledger entry with its
`[applies-to]` scope tag. See `SKILL.md` for entry format and filtering rules.

## Gotchas
- `gotcha-follow-up-claims.md` — [phase 5, 7] — Check claims before offering closed follow-ups
- `gotcha-closed-follow-ups.md` — [phase 5, 7] — Keep named follow-ups reachable after automatic closure
- `gotcha-retire-open-checks.md` — [phase 6, 7] — Retirement accounts for work open before the revision
- `gotcha-card-groups.md` — [phase 5] — Filter work names before building page groups
- `gotcha-old-sender-recovery.md` — [phase 1, 3, 7] — A spec layout protects the board while the sending computer owns recovery
- `gotcha-rebased-paths.md` — [phase 3, 7] — A rebased PR can change a manual path before its last commit
- `gotcha-legacy-release-intents.md` — [phase 3, 4, 7] — A new sender can replay an old release decision
- `gotcha-release-evidence.md` — [phase 3, 7] — One green gate proves only its own merge

## Principles
- `principle-preserve-obligations.md` — [phase 1, 4, 6] — Keep waits, evidence and approvals attached to the work

## Domain

## Decisions
- `decision-build-and-release.md` — [phase 3, 4, 5] — Keep the build, release and crew decisions separate
- `decision-no-watch-and-wait-phases.md` — [general, load-bearing] — a check is one look that decides what is built next

## Workarounds
