---
kind: gotcha
applies-to: [phase 11, load-bearing]
created: 2026-12-23T18:34:15-08:00
---

# A Codex worker's proof that it stopped is saved only after `session end`

`dispatchWithCrews` (`commands/crew/arriving-worker.ts`) calls `saveEndProof` when the command was `session end`. Later nobody can see that the worker's helpers stopped too, and its slot stays taken. A command that ends a session in one step, like `finish`, has to ask for the proof as well. `tests/codex-entry.test.ts` shows how to check it through the entry.
