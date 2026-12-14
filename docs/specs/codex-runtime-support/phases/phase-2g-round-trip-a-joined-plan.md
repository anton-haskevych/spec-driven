---
needs: [2e]
pr: O
---

# Phase 2g — Round-trip a joined plan

**Goal:** Round-trip a joined plan.

**Outcome:** An existing file plan can join the board and return without losing progress.

**Files to touch:**

- `tools/commands/managed-join.ts`, `tools/plan/phase-writer.ts`, `tools/record/write.ts` and their focused tests.

## Implementation guidance

Exercise existing join, tidy, import, export and unjoin handlers through one authority boundary. Keep unknown layouts closed.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Route approved import and export using the current plan version. Reject stale requests and preserve unrelated cards.
- [x] Recover an interrupted unjoin without exposing a competing file plan or silently dropping local changes.
