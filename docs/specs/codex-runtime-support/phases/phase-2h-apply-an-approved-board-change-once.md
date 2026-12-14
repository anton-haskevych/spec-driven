---
needs: [2e]
pr: O
---

# Phase 2h — Apply an approved board change once

**Goal:** Apply an approved board change once.

**Outcome:** A user can change a task or field and recover an offline edit under its original author.

**Files to touch:**

- `tools/runtime/codex/board-decision.ts`, `tools/runtime/codex/phase-structure.ts`, `tools/record/replay.ts` and their focused tests.

## Implementation guidance

Compose existing batch, field and queue handlers. Cover plan apply, split, task moves, dependencies, owner, focus, ship and status. A deployment marker requires real gate evidence.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Route versioned batch and field decisions atomically. Refuse stale authorization and partial changes.
- [x] Keep eligible offline work visible. Verify original-editor replay, explicit conflict decisions and no duplicate application.
