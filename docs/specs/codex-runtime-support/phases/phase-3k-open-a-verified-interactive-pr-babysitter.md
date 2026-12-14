---
needs: [3a, 3]
pr: T
---

# Phase 3k — Open a verified interactive PR babysitter

**Goal:** Open a verified interactive PR babysitter.

**Outcome:** An authorized reviewer reaches the exact PR in its existing checkout.

**Files to touch:**

- `tools/launch/interactive-pr.ts`, `tools/launch/interactive-hold.ts`, `babysit.md` and their focused tests.

## Implementation guidance

Preserve the current ship mode, deployment rules and exact head. Use controlled repositories for effects.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Reject missing or busy worktrees and stale checks. Preserve hold through review, fixes and a changed head.
- [x] Bind an authorized merge and close report to current approval, review and deployment evidence.
