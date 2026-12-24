---
kind: gotcha
applies-to: [phase 11, load-bearing]
created: 2026-12-23T18:34:15-08:00
---

# A Codex worker's proof that it stopped is saved only when a command calls `ended()`

Later nobody can see that the worker's helpers stopped too, and its slot stays taken. `dispatchWithCrews` (`commands/crew/arriving-worker.ts`) gives every command `ended()`, and `session end` and `finish` call it. Another command that ends a session has to call it as well. `tests/codex-entry.test.ts` shows how to check it through the entry.
