---
needs: [3e]
pr: S
---

# Phase 3f — Close only the owned worker and its children

**Goal:** Close only the owned worker and its children.

**Outcome:** A worker frees capacity only when all owned work has actually ended.

**Files to touch:**

- `tools/crew/worker-control.ts`, `tools/runtime/codex/worker-cleanup.ts`, `tools/runtime/codex/worker-processes.ts` and their focused tests.

## Implementation guidance

Separate interruption, child termination and archive acknowledgements. Use the persisted handle and inspect the current turn again.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Cover foreground and yielded children, failed interruption and a later user continuation. Keep ambiguous reservations held.
- [x] Verify descendant cleanup and archive acknowledgement. Refuse to release capacity after an uncertain control outcome.
