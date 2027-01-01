---
kind: decision
applies-to: [phase 3+, load-bearing]
created: 2026-12-31T23:05:26-08:00
---

# What the check remembers: conclusions or facts

**Status: open — needs a human call.** Asked on 2026-12-31 and on the board at phase 6. Phases 1, 2 and 6a hold for both answers.

**Conclusions** (the plan as written): per spec, "this is what follows, judged from these facts". Only the changed spec is judged, as the brief says. Needs a stamp with every input, rows per version, a time limit, and a way for a reader to know that a row is current.

**Facts** (recommended by the review, and decided in `seed.md` before `design.md` left it out without a reason): the answers of Git between two fixed commits, in one hub table. "This commit is in that PR", "this merge is on main", "these paths changed". The conclusion is worked out in memory for the whole board when something moved.

Measured on the CRM board, 2026-12-31, read-only, PR half only: 158 specs led to 20 Git processes and 16 different answers. 7 never change. 9 are "adds code of its own", and at most 6 of those depend on main. The release half has 31 merges whose two answers never change once the merge is on main. Working out everything takes 75 ms (wave 3) to 430 ms (this run, with its 20 processes).

- For facts: nothing goes stale, two versions share them, a retry finds them, a board load can read them, and most findings below fall away.
- Against: each change goes through the whole board in memory, so that part still grows with the board.
- Traps: a "no" from a shallow clone isn't stored. "Unknown" is never stored. `addsNoCode` says "no" for two reasons, and only the second reads main, so that one is stored with main's tip.

## If facts
Rewrite phases 3, 3a and 3b into one (the table, both halves and `staleForDoc` read it), make phase 6 the same store behind `gitMergeEvidence`, and let phase 5 read it. An answer that isn't there is "not checked yet" and never leads to the advice to clear a wait. Drop `judged_specs`, the stamp of a spec and the random comparison.

## If conclusions
These verified findings have to go into the plan first. Details are in the [review](../reviews/2026-12-31-facts-or-conclusions.md).
1. How a reader knows that a row is current (F1). Simplest: only while the row of the project is current.
2. `unproven` holds phase and PR, and the advice also covers open tasks and a missing head (F2).
3. `main_tip` is set only when main was read (F3).
4. A file that gathers the facts per spec. A rules file may not hash or load `ownsPr` (F4).
5. A recorder per spec over one shared store of answers, and a type of its own for kept answers (F5, F6).
6. `staleForDoc` asks for ancestry on a board load (F7).
7. Rows of specs that left the board go away (F8).
8. The random comparison treats facts found by time apart (F9).
9. Phase 3a waits for phase 6, not phase 3 (F10).
10. The settle doesn't know exact merge times, and the stamp lists them (F11).
