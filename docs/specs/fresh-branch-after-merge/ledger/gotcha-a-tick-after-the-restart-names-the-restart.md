---
kind: gotcha
applies-to: [phase 3]
created: 2026-12-31T20:24:10-08:00
---

# A tick after the restart names the restart commit

`phase tick` records HEAD. On a restarted branch that is the restart commit, which no PR's head contains, so carried work would look new. `addsNoCode` in `plan/merge-proof.ts` credits a commit that holds the PR's head and adds no code to it and main.

Once later code stands between, the tick looks new and only `--commit <the real one>` gives the old PR its credit.
