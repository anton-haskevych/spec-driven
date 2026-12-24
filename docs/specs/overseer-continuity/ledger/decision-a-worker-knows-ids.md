---
kind: decision
applies-to: [phase 2+]
created: 2026-12-24T12:53:33+00:00
---

# A worker's row says which instructions it knows, and nothing lists who still has to be told

`workers.known_instructions` holds ids. Who has to be told what is the difference to `currentInstructions` for that worker, so a crash, a second correction or a resumed worker needs no repair. A list of waiting messages would go out of date with every correction.

A Claude worker here has no receipt for a message. It counts as told once it ran `crew instructions` for its own work, never because a line was printed for the overseer. A lost message brings no ids with it: only `afterMessage` takes them over, not `afterLostMessage`.
