---
kind: decision
applies-to: [phase 3+, load-bearing]
created: 2026-12-31T23:05:26-08:00
---

# The check remembers facts from Git, not conclusions

**Facts.** "facts. Lock it in" (Anton, 2027-01-01). The price was named in the question: each change goes through the whole board in memory, which bends the brief's "only what it belongs to is checked and updated". Don't open it again without a measurement.

**Conclusions** (rejected, the plan before the review): per spec, "this is what follows, judged from these facts". Only the changed spec is judged, as the brief says. Needs a stamp with every input, rows per version, a time limit, and a way for a reader to know that a row is current.

**Facts** (chosen, recommended by the review, and decided in `seed.md` before `design.md` left it out without a reason): the answers of Git between two fixed commits, in one hub table. "This commit is in that PR", "this merge is on main", "these paths changed". The conclusion is worked out in memory for the whole board when something moved.

Measured on the CRM board, 2026-12-31, read-only, PR half only: 158 specs led to 20 Git processes and 16 different answers. 7 never change. 9 are "adds code of its own", and at most 6 of those depend on main. The release half has 31 merges whose two answers never change once the merge is on main. Working out everything takes 75 ms (wave 3) to 430 ms (this run, with its 20 processes).

- For facts: nothing goes stale, two versions share them, a retry finds them, a board load can read them, and most findings below fall away.
- Against: each change goes through the whole board in memory, so that part still grows with the board.
- Traps: a "no" from a shallow clone isn't stored. "Unknown" is never stored. `addsNoCode` says "no" for two reasons, and only the second reads main, so that one is stored with main's tip.

The findings of the [review](../reviews/2026-12-31-facts-or-conclusions.md) that waited for this fell away with the stamp of a spec. What stayed is in phases 5 and 6: a board load must tell "not seen yet" from "not proven", and `staleForDoc` takes its answer from the same table.
