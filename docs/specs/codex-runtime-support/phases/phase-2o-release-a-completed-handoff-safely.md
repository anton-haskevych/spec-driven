---
needs: [2m, 2n]
pr: P
---

# Phase 2o — Release a completed handoff safely

**Goal:** Release a completed handoff safely.

**Outcome:** Only fully published work frees the original claim and checkout.

**Files to touch:**

- `tools/close/gather.ts`, `tools/close/verdict.ts`, `tools/commands/close-check.ts`, `tools/runtime/codex/managed-end.ts` and their focused tests.

## Implementation guidance

Reuse close checks for local-only commits, pending board changes, docs, PR group and worktree state. Consume verified publication evidence.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Recheck ownership, remote commits and the queue before releasing the matching claim and registration.
- [x] Recover interrupted cleanup without deleting a busy tree or touching the next owner.

[Private release results](../research/phase-2o/2026-12-12-release-results.md) cover the bound dispatcher, exact recovery and retained checkout. Group P owns installed acceptance. Phase 3h owns worker shutdown verification and refill.
