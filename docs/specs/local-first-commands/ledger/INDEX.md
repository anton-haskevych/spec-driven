# Ledger Index (layout v1)

One row per ledger entry with its `[applies-to]` scope tag.

## Gotchas
- `gotcha-unsent-changes-are-asked-four-times.md` — [phase 5, 6, load-bearing] — send first, then ask only about what was sent
- `gotcha-a-later-look-voids-the-earlier-one.md` — [phase 1] — rows are guarded one by one, and no look holds a lease
- `gotcha-ancestry-loop-is-the-folders.md` — [phase 1] — the 70 history checks were folders, not PRs
- `gotcha-numbers-given-again-on-the-way.md` — [phase 6] — save the number, in a new kind
- `gotcha-a-row-does-not-say-everything-about-revise.md` — [phase 6] — several specs, 500 operations and the words are still open

## Principles
## Domain
## Decisions
- `decision-what-arrives-last-counts.md` — [phase 5a, 6, 6a] — both are told, nobody is refused
- `decision-new-phase-files-stay-files.md` — [phase 5, 6] — an empty template needs no delivery of its own

## Workarounds
