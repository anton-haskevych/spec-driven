---
kind: gotcha
applies-to: [phase 2, 6]
created: 2026-12-30T02:37:57-08:00
---

# A local worker never reaches `deliverPhase`

`deliverPhase` is called only by the cloud's tick (`commands/crew/cloud-ports.ts`). A worker on this computer ends in `finish` (`close/`), and the overseer hears of it from `endLine` in `crew/ended-work.ts`. A change to what leaves a branch needs both.
