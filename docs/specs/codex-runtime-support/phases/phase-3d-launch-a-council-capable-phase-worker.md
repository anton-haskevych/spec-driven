---
needs: [3b, 3]
pr: S
---

# Phase 3d — Launch a council-capable phase worker

**Goal:** Launch a council-capable phase worker.

**Outcome:** A worker receives one phase with enough authority and capacity to run the required review steps.

**Files to touch:**

- `tools/runtime/codex/worker-start.ts`, `tools/crew/brief.ts`, `execute.md`, `crew-brief.md` and their focused tests.

## Implementation guidance

Bind the exact release, tree, turn, phase and brief. Keep the receipt-only test separate from the execution request. No recursive crews.

The [revised capacity decision](../ledger/decision-execution-capacity.md) supersedes the original per-root qualification mechanism. Preserve the completed work and its historical evidence. Phase 3g owns replacing the pre-dispatch reviewer count through the actual launch path. A receipt still cannot prove execution or successful review.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Reserve the target and slot once. Confirm a fresh worker can run read-only recon and independent council reviewers without changing model or permissions.
- [x] If delegation is unavailable, return a specific hold before implementation. Preserve uncertain launches and never count a delivery echo as work.
