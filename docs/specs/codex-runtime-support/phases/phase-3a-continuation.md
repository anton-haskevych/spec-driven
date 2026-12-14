---
needs: [2d, 4d]
pr: R
---

# Phase 3a — Route numbered execution choices

**Goal:** Route numbered execution choices.

**Outcome:** One or several selected phases reach the requested host without duplicating work.

**Files to touch:**

- `tools/launch/routing.ts`, `tools/launch/numbered-menu.ts`, `tools/launch/continuation-entry.ts` and their focused tests.

## Implementation guidance

Consume the launch operation through injection. Use the typed request and an isolated recording port. Phase 3 owns actual terminal delivery.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Bind each number to the same fresh ready target and deduplicate worktrees. Preserve host inheritance and explicit overrides.
- [x] On partial delivery retain acknowledged and uncertain targets. Retry only proven unsent selections after refreshing authority.
