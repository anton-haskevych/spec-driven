---
needs: [2d, 4d]
pr: I
---

# Phase 4a — Recover an approved planning session

**Goal:** Recover an approved planning session.

**Outcome:** An author can return to the right approved brief without silently creating a second plan.

**Files to touch:**

- `tools/runtime/codex/planning-entry-local.ts`, `tools/runtime/codex/planning-request.ts`, `prep.md` and their focused tests.

## Implementation guidance

Recover the staged approval and later prep changes separately. Reuse the existing overlap and research checks.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Distinguish existing specs, prep-only folders and new ideas. Preserve the original quote and explicit approval decisions.
- [x] Reject stale author evidence and competing board state. Resume prep without duplicating research or publishing.
