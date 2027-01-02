---
kind: gotcha
applies-to: [phase 3+, load-bearing]
created: 2027-01-01T19:29:05-08:00
---

# A cut clone is wrong about "adds no code" in both directions, and a killed Git looks like "no"

Tried with Git 2.54. In a shallow clone `merge-base --is-ancestor` says "no" with exit 1 though the answer is "yes". `git log A --not head main` ends with 0 and lists too much (a cut commit counts as a root with its whole tree) or too little. "Yes" and the paths of a merge are never wrong there. `git fetch --depth` cuts a whole clone at any moment, so ask after the answer.

`Bun.spawnSync` has no exit code for a process that a signal ended. The runner made that 1, which reads as a firm "no".

`merge-base --is-ancestor X X` says whether this clone has X. Never keep that: clones share the hub.
