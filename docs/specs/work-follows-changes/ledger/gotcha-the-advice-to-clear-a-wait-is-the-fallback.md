---
kind: gotcha
applies-to: [phase 5]
created: 2026-12-31T23:05:26-08:00
---

# Without an owed merge an overseer is told to drop the dependency

`mergeWaitLine` (`crew/release-check.ts:64-73`) prints `phase set … --needs-merged none` whenever no owed merge is found. Today every board load asks Git first, so that is right. Once a load reads remembered answers, "not checked yet" looks the same as "not proven", and the advice deletes a real dependency.

Not checked yet says that a tick records it. Checked and still missing, also because a task is open, keeps today's line.
