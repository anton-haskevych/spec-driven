---
kind: gotcha
applies-to: [phase 3gb]
created: 2026-12-12T19:36:37-08:00
---

# A notification can invalidate its own worker

The managed crew registration derives the run generation from the run file identity and version in `runtime/codex/crew-registry-read.ts`. Appending a timer to that file can orphan the worker that asked the question. Changing the board question to record delivery can also invalidate the user's pending reply.

Keep the run's per-question receipt beside the controller confirmations in `spec-board/`. The machine census rejects unexpected files inside `spec-board/crew/`. If an earlier private receipt is present there, preserve it for reconciliation before any retry. Use a stable key and compare the proposal and authority inside the receipt. Save intent before sending, reconcile uncertain delivery by its original ID and leave the slot alone. The answer still belongs to the versioned question. See [decision isolation](decision-blocker-isolation.md).
