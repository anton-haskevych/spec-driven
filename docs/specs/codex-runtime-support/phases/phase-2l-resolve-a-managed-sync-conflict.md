---
needs: [2j]
pr: P
---

# Phase 2l — Resolve a managed sync conflict

**Goal:** Resolve a managed sync conflict.

**Outcome:** The next session sees which edits are still local after a conflict.

**Files to touch:**

- `tools/commands/managed-sync.ts`, `tools/commands/resolve-docs.ts`, `tools/runtime/codex/sync-entry.ts` and their focused tests.

## Implementation guidance

Reuse existing sync and docs resolution. Keep publication separate. Recheck both tips after user decisions.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Handle branch and main documentation policies without overwriting a late rewind, deletion or independent edit.
- [x] Leave unresolved work recoverable on refusal and permit only an explicitly approved resolution.
