---
kind: decision
applies-to: [phase 2, 4, 5]
created: 2026-12-21T19:22:45-08:00
---

# Commands left running by a dead worker are not tracked

The first design promised to hold until they end. No contract could express it and no incident shows it. The next worker is told about unsaved edits instead. Locks still check, because the process table is already read there. Revisit if two writers are ever seen in one folder.
