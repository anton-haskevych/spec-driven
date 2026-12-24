---
kind: domain
applies-to: [phase 4, 4a, 5]
created: 2026-12-23T23:11:44-08:00
---

# What carrying a cloud worker's work home relies on, and only its launch can give

- **`cloud.base` on the row**: the commit its branch was cut from. Without it nobody can say which commits are the worker's.
- **A row for its folder** (`workHere` in `sessions/phase-folders.ts`), as `claim take` writes one. Without it "this session lost its phase" is never
  noticed for a cloud worker, because everything is written under its id (`cloud-xxxxxxxx`), and a person who took the phase over would get its ticks.
- **The phase's own branch open in the folder**, and named in `branch`. Carrying pushes to the branch that is open there.
- **A spec on the board.** Ticks need task ids. The launch should refuse a spec that still has its plan in files.
