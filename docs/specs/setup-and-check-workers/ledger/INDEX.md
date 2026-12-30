# Ledger Index (layout v1)

One row per ledger entry with its `[applies-to]` scope tag.

## Gotchas
- `gotcha-done-is-not-landed.md` — [phase 2, 3, 6] — A ticked phase without code can still be only on this computer
- `gotcha-two-ends.md` — [phase 2, 6] — Local workers end in `finish`, only the cloud in `deliverPhase`
- `gotcha-wrapped-notes.md` — [phase 5, 6, 7] — One wrapped note line loses all notes of the commit

## Principles
## Domain
- `domain-what-a-cloud-check-reaches.md` — [phase 7] — No websites, `gh` over REST only, a browser for local pages
## Decisions
- `decision-places-in-the-layout.md` — [phase 1+, load-bearing] — Places are a field of `specLayout`, never groups
- `decision-cloud-stays-closed-first.md` — [phase 2, 6, 7] — No setup or check in the cloud before phase 7

## Workarounds
