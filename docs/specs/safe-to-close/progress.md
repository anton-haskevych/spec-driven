# Safe to Close — Progress

> On the board since 2026-11-28. This list is frozen; the board is the source.

> This file is a thin index. Phase details live in `phases/phase-<N>-<slug>.md`. Forward-propagating learnings live
> in `ledger/`. Ephemeral state lives in `in-flight/phase-<N>.md`. Pre-PR checks and PR-readiness live in
> `pr-opening.md`. Never write session logs, handoff blocks, or verification steps here.

## Success metrics

- Anton stops asking "is it on main? can I close?": the last line of every session answers it.
- No `diverged on main` left for the next session: a conflicted publish is resolved in the session that hit it.
- No "you're running out of context, hand off" from Anton: the hook says it at 500K / 700K.

## Phases

- [ ] Phase 1 — Send to origin, and resolve a docs conflict → `phases/phase-1-send-and-retry.md`
- [ ] Phase 2 — Close check and the close sentence → `phases/phase-2-close-check.md`
- [ ] Phase 3 — Prep, create and ideas send their docs → `phases/phase-3-every-mode-sends.md`
- [ ] Phase 4 — Reconcile before the commit → `phases/phase-4-reconcile.md`
- [ ] Phase 5 — Stop hook for unsaved work, every session → `phases/phase-5-unsaved-work-hook.md`
- [ ] Phase 6 — Context budget hook (500K / 700K) → `phases/phase-6-context-budget.md`
