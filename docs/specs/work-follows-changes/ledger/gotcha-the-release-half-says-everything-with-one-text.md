---
kind: gotcha
applies-to: [phase 1, 2, 3b, 7]
created: 2026-12-31T23:05:26-08:00
---

# One text means "can't run here", "waits" and "failed"

`settleLive` returns a string for a source checkout, for a board that is off (a default), for a manual release and for a failed write (`sync/settle-live.ts:56-84`). `recordSeenPrs` returns nothing at all after a failed write (`plan/record-seen-prs.ts:36-39`).

Whoever decides from it whether to start again gets it wrong both ways: a process every round, or a failure nobody repeats. Phase 2 gives it a typed result.
