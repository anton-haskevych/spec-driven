# Ledger Index (layout v1)

One row per ledger entry with its `[applies-to]` scope tag.

## Gotchas
- `gotcha-the-release-half-says-everything-with-one-text.md` — [phase 1, 2, 3b, 7] — One text means can't run, waits and failed
- `gotcha-the-advice-to-clear-a-wait-is-the-fallback.md` — [load-bearing] — No owed merge found makes an overseer drop the dependency; what a board counts as open
- `gotcha-a-shared-answer-brings-no-commit.md` — [load-bearing] — Another clone's "yes" fetches nothing; use `hasShipped`
- `gotcha-a-failed-git-call-reads-as-no.md` — [phase 3+, load-bearing] — Fixed for the settle in phase 6; never store an unknown
- `gotcha-a-quiet-check-still-visits-the-board.md` — [phase 2+, load-bearing] — Gone since phase 6; count calls to the board beside Git
- `gotcha-the-hubs-main-is-behind-what-was-just-read.md` — [phase 6, 7, 8] — A plain comparison refuses nearly every write; use `watchMain`
- `gotcha-a-spec-skipped-while-claimed-can-look-unchanged.md` — [phase 4, 7] — Solved in phase 3 with `passedOver`
- `gotcha-a-cut-clone-lies-about-more-than-no.md` — [phase 3+, load-bearing] — Shallow clones and killed Gits give firm wrong answers; what may be kept
- `gotcha-checked-is-only-when-github-was-asked.md` — [phase 7, load-bearing] — A held merge has `checked: 0`; a fresh one without its time would count as old
- `gotcha-a-wait-has-to-come-from-every-merge.md` — [phase 4, 7, load-bearing] — Never read the pause from `why`; a new cause needs its own `again`
- `gotcha-a-time-limit-turns-helper-questions-into-facts.md` — [phase 7, 8, load-bearing] — Look at each `code === 0` behind a limit; "had to wait" is no "no"

## Principles
## Domain
- `domain-what-a-settle-costs-now.md` — [phase 8, load-bearing] — 141 Git processes became 0 for a quiet round, 20 for one changed spec; how it was measured on a copy
## Decisions
- `decision-what-the-check-remembers.md` — [phase 3+, load-bearing] — Keep facts from Git, work conclusions out in memory
- `decision-who-hears-that-a-spec-is-stuck.md` — [phase 7, 8] — After the second failed try, in the tick and under board views; never from a wait

## Workarounds
