---
kind: gotcha
applies-to: [phase 1, 3, 4]
created: 2026-12-20T17:00:57-08:00
---

# A moved task can receive old evidence

The tick writer follows a task ID across phases. After a repair, an offline commit can refer to a task that now requires the installed release. Compare the current obligation before pushing and recording delayed work. Keep valid retries and preserve incompatible evidence for reconciliation.

An old deployment date also survives a simple task addition. Preserve the deployed phase and assign later work to a successor.
