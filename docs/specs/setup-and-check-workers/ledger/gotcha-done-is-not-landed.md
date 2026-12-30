---
kind: gotcha
applies-to: [phase 2, 3, 6]
created: 2026-12-30T02:37:57-08:00
---

# A ticked phase without code is not on origin yet

`crew/read-landed-work.ts` counts every phase without code as shipped, and the crew then says "all work on origin". Its worker can still die before `finish`, with the documents only in its folder. For a phase with a place of its own, landed means: documents on main, branch tip on origin.
