---
needs: [4a]
pr: I
---

# Phase 4e — Capture and promote an idea

**Goal:** Capture and promote an idea.

**Outcome:** The same idea can become a scoped prep session without a duplicate card or file.

**Files to touch:**

- `idea.md`, `tools/backlog/`, `tools/runtime/codex/planning-entry.ts`, the shared card source readers and their focused tests.

## Implementation guidance

Use the existing backlog and card rules. Respect isolated and joined authority.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Preserve source wording through capture, closure, drop and promotion. Reject duplicate or stale decisions.
- [x] Hand the approved idea to prep in the same session and leave isolated repositories local.
