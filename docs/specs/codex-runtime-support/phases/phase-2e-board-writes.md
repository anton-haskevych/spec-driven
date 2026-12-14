---
needs: [2d]
pr: O
---

# Phase 2e — Register a crew and record one attributed task

**Goal:** Register a crew and record one attributed task.

**Outcome:** The overseer and a worker see one joined task change under the right editor.

**Files to touch:**

- `tools/commands/managed-board.ts`, `tools/runtime/codex/board-action.ts`, `tools/tests/fixtures/board-action-proof.ts` and their focused tests.

## Implementation guidance

Recover the board driver. Keep the original registration distinct from the worker. Other command families move to 2g–2i and 2p.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Bind registration, end, stamps and plan-change notices to the actual session. Exercise simultaneous sessions, stale stamps and clean removal without attributing one user's work to another. — research/phase-2e/2026-12-12-concurrent-hosts.md
- [x] Route an approved task edit through the recovered entry and read back the plan version and actor. Reject a stale edit and end only the caller’s registration.
- [x] Test file-backed and joined specs, incompatible layouts, offline reads, replay, conflicts, concurrent edits, unknown fields and refused writes. Never manufacture a competing file plan or replay a write under the wrong owner. — research/phase-2e/2026-12-12-replay-compatibility.md
- [x] Prove a change from each installed host appears in the other's next read with correct attribution. Preserve current Claude behavior and prevent automatic publication in isolated mode. — research/phase-2e/2026-12-12-two-host-edits.md
