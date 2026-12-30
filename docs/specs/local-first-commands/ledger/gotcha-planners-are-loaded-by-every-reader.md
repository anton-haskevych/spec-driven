---
kind: gotcha
applies-to: [phase 6+]
created: 2026-12-29T21:50:10-08:00
---

# Whoever reads the board loads every planner

`plan/intents.ts` names the planner of each saved kind, and every reader of the board loads it. So a planner may not import what knows Git, files or the hub, or `pr/actions` and all commands load that too. `module-boundaries.test.ts` checks it for the revision and lists its pure files (`planner`). Add a new one there.
