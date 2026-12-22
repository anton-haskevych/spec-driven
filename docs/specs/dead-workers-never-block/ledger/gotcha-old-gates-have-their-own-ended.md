---
kind: gotcha
applies-to: [phase 2, 4, load-bearing]
created: 2026-12-21T19:22:45-08:00
---

# Old gates keep their own idea of ended or taken

A correct liveness answer is not enough. These refuse on their own: `releaseBackground` (`endedJob`, twice), `canDispatch` (any claim on the phase or folder), `appendReceipt` (same title in the run file, after the send) and `interruptedRetirement` (matches by title). Test each dead-worker case through the real closing or launch path.
