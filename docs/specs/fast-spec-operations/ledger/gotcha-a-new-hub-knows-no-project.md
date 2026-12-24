---
kind: gotcha
applies-to: [phase 9, 10, 11, load-bearing]
created: 2026-12-23T15:59:17-08:00
---

# A rebuilt hub knows no project, and that is not a project without an origin

After damage only some tables are copied (`comesBackFrom` in `hub/schema.ts`). `projects` and `clones` come back with the next command, the board and the claims with the next round, main's documents after that. A hook runs in between. `seenBy` read "no remote" from a missing row, took the project for one without an origin, and told a session that nobody holds its phase. Then it saved the empty board as heard.

Before you act on something that isn't in the hub, ask whether it was read since the hub is new. The old test missed this, because its rebuild put the project's row back by hand. Use the simulator's `rebuild`, which copies with the real code.
