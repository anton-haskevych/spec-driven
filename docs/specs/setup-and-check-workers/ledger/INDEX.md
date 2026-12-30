# Ledger Index (layout v1)

One row per ledger entry with its `[applies-to]` scope tag.

## Gotchas
- `gotcha-a-new-board-is-read-late.md` — [phase 5, 6, 7] — A throwaway project needs the hub read again after its first join
- `gotcha-done-is-not-landed.md` — [phase 2, 3, 6] — A ticked phase without code can still be only on this computer
- `gotcha-two-ends.md` — [phase 2, 6] — Local workers end in `finish`, only the cloud in `deliverPhase`
- `gotcha-wrapped-notes.md` — [phase 5, 6, 7] — One wrapped note line loses all notes of the commit
- `gotcha-evidence-that-begins-like-a-commit.md` — [phase 6, 7] — Seven digits at the start of evidence read as a commit

## Principles
## Domain
- `domain-what-a-cloud-check-reaches.md` — [phase 7] — No websites, `gh` over REST only, a browser for local pages
## Decisions
- `decision-places-in-the-layout.md` — [phase 1+, load-bearing] — Places are a field of `specLayout`, never groups
- `decision-own-work-is-read-from-the-reflog.md` — [phase 1+] — When a folder may follow its base sideways
- `decision-a-held-claim-means-not-arrived.md` — [phase 2, 3, 6] — A finished phase whose claim is held is still on its way
- `decision-a-question-is-no-failed-try.md` — [phase 3, 6, 7] — Asking uses up none of the two tries
- `decision-cloud-stays-closed-first.md` — [phase 2, 6, 7] — No setup or check in the cloud before phase 7 [superseded → decision-a-closed-cloud-worker-can-still-act.md]
- `decision-a-closed-cloud-worker-can-still-act.md` — [phase 7] — Look at the own branch before an outside change, and setup never goes there by itself

## Workarounds
