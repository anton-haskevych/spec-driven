---
needs: [3d]
pr: S
---

# Phase 3e — Reconnect to the assigned worker turn

**Goal:** Reconnect to the assigned worker turn.

**Outcome:** After a disconnect the overseer follows the same work without starting another session.

**Files to touch:**

- `tools/runtime/codex/worker-reconnect.ts`, `tools/runtime/codex/worker-observe.ts`, `tools/crew/worker-reconcile.ts` and their focused tests.

## Implementation guidance

Use the persisted source, launch key and generation. Bound pagination and preserve unknown evidence.

Integrate the existing reconnect work first. [Delegation support](../ledger/decision-execution-capacity.md) says nothing about whether dispatch occurred. Preserve actual send and turn evidence through lifecycle and restart. Recovery must not require spare reviewers or a new qualification challenge. Exercise the real decision caller with controlled inputs, including a later user turn. Missing dispatch evidence holds the reservation. Do not repeat a send to manufacture proof.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Reconnect after a lost response or restart. Reject duplicate or incomplete evidence and later human turns.
- [x] Route attention, approval and input to the exact worker. Do not infer a decision from another session.
