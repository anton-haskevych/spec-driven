---
kind: gotcha
applies-to: [load-bearing]
created: 2026-12-31T23:05:26-08:00
---

# Without an owed merge an overseer is told to drop the dependency

`mergeWaitLine` (`crew/release-check.ts`) prints `phase set … --needs-merged none` whenever no owed merge is found. A board load asks no Git since phase 5, so `board/seen-merges.ts` calls a merge owed as long as it may still be proven.

What is open there: nothing is kept about the question, no current settle looked, and `judged_projects.unanswerable` doesn't name it. The stamp alone isn't enough. It changes with every claim, and each time the line changes it wakes the overseer. A missing commit would then switch it back and forth.

A settle that failed for GitHub is no reason to call a merge open. Only Git's silence is.

A waiter that exists only in files is unknown to the settle. For a finished producer the line can then switch when the board changes, and it ends with the advice. That is right: nobody would ever record that merge.
