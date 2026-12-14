---
needs: [2d, 4d]
pr: P
---

# Phase 2f — Recover a saved handoff note

**Goal:** Recover a saved handoff note.

**Outcome:** An interrupted handoff keeps one note and its approved progress.

**Files to touch:**

- `tools/runtime/codex/native-joined-handoff.ts`, `tools/runtime/codex/phase-note.ts`, `tools/plan/joined-handoff-note.ts` and their focused tests.

## Implementation guidance

Recover the existing note work. Reuse the stored note comparison for answered questions. Leave code publication and merge-back to 2m and 2n.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Verify a retry finds the same note once. Preserve the answer and refuse unresolved questions, incompatible versions and a different owner.
- [x] Allow clearing only with the original receipt, preserved progress and a safe next save. Otherwise refuse without clearing.
