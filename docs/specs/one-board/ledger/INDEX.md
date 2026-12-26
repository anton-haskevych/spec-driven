# Ledger Index (layout v1)

Warm cache for forward-propagating learnings. One row per ledger entry with its
`[applies-to]` scope tag. See `SKILL.md` for entry format and filtering rules.

## Gotchas
- `gotcha-card-source-lookup.md` — [phase 5] — Preserve origin lookup through masking and linking
- `gotcha-upkeep-card-ids.md` — [phase 5] — Allocate imports alongside joins and card repairs
- `gotcha-unjoin-before-banner.md` — [phase 1, 3, 5] — Respect unjoins even before a banner lands
- `gotcha-file-reopen.md` — [phase 1, 2, 3] — Recheck file status across the record push
- `gotcha-archive-identity.md` — [phase 5] — Verify source bytes and archive names

## Principles
- `principle-preserve-plan.md` — [phase 1, 3] — Preserve obligations during migration

## Domain

## Decisions
- `decision-confirmed-coverage.md` — [phase 1, 2, 3] — Confirm IDs at delivery
- `decision-card-views.md` — [phase 4, 5] — Fold only after search and classification

## Workarounds
