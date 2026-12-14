---
needs: [4e]
pr: I
---

# Phase 4f — Create a valid plan from approved prep

**Goal:** Create a valid plan from approved prep.

**Outcome:** The author can finish prep and creation in one conversation.

**Files to touch:**

- `create.md`, `tools/runtime/codex/planning-entry-native.ts`, `tools/graph/` and their focused tests.

## Implementation guidance

Preserve approved research, taxonomy, gates, ledger, task phases and PR groups. Keep the board authoritative for joined plans.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Build and validate the approved file plan in the original author session and reject changed inputs.
- [x] Verify an isolated commit records pending shared actions and never stamps, syncs or pushes.
