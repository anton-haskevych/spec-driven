---
needs: [2d, 4d]
pr: T
---

# Phase 3c — Report one crew’s work and holds

**Goal:** Report one crew’s work and holds.

**Outcome:** The overseer can see which worker needs attention without changing capacity.

**Files to touch:**

- `tools/crew/managed-status.ts`, `tools/runtime/codex/crew-status.ts`, `tools/tests/crew-status-git.ts` and their focused tests.

## Implementation guidance

First vacancy. Recover the two-worker observation fixture. Use the current WorkerObserver interface and a recording reader while 3b owns registry changes. Consume the real registry at 3g.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Show owned, waiting and uncertain work from the recorded run. Surface the verified question and eligible independent work.
- [x] Reject stale controller or plan evidence and demonstrate that observing two workers cannot launch, release, approve or archive either.
