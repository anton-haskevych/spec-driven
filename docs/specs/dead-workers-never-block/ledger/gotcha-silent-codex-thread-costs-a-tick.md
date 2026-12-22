---
kind: gotcha
applies-to: [phase 4, 5, 6]
created: 2026-12-21T23:07:48-08:00
---

# A Codex thread that never answers costs every tick its time limit

Tick asks Codex once before it recovers and refills (`askCodex` in `crew/held-work.ts`). Threads are read side by side, so the cost is one limit, not one per thread. On the real CRM records one dead thread took 15 seconds on December 21.

A tick with `--no-launch` or a paused run does not ask, and its Codex work holds. Settling such a launch in phase 4 removes the wait. Do not read Codex again inside the same tick, pass the readings on.
