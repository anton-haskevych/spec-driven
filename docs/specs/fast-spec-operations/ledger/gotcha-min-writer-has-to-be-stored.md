---
kind: gotcha
applies-to: [phase 8]
created: 2026-12-23T12:38:44-08:00
---

# A higher `WRITER` in the code stops nobody

`min_writer` is written only into a new hub (`hub/open.ts`). An existing one keeps its number, so the move of claims and changes has to store the new one. Only the move may do that. If opening the hub did it, a command that only looks would stop every session on the computer.

Versions up to 2.100 don't read it. Against them the move still needs the old exclusive lease, so that code stays beside the moves (`crew/move/`) until they are deleted.
