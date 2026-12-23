---
kind: gotcha
applies-to: [phase 5, 7, 9]
created: 2026-12-23T05:13:54-08:00
---

# A finished phase of a plan in files looks open on the board

The board reads such a plan from the default branch, so a phase that was ticked on its branch stays open there until the
merge. Whoever asks "is it done?" about ended work has to read the plan in that worker's own folder (`worldOf` in
`crew/ended-work.ts`).

Without that a crew started the same phase again after every worker, and the line about the end said "all work on origin"
at the same time. Tests with joined plans never show it. `crew-tick.git.test.ts` runs a plan in files.
