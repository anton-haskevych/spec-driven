---
needs: [2f, 2k, 2l]
pr: P
---

# Phase 2m — Publish an interrupted handoff exactly once

**Goal:** Publish an interrupted handoff exactly once.

**Outcome:** A fresh receiver finds the intended code and note after a failed or uncertain send.

**Files to touch:**

- `tools/runtime/codex/{phase-dispatch,phase-handoff,phase-publication,phase-approval,phase-note-reconcile}.ts` for bound handoff and prior approvals.
- `tools/commands/{phase-send,managed-handoff}.ts` with the existing publication, claim and note checks. Registered callers in `tools/tests/record-tick.git.test.ts`.

## Implementation guidance

Reconcile pending regression tests against current code. Use existing file and joined publication paths. Do not retry the historical projects.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Differentiate rejected sends from lost replies. Verify remote tips and retry only the missing approved effect.
- [x] Confirm readback with no duplicate note or push. Retain the claim on uncertainty.
