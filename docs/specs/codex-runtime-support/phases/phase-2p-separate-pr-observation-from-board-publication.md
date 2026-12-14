---
needs: [2e]
pr: O
---

# Phase 2p — Separate PR observation from board publication

**Goal:** Separate PR observation from board publication.

**Outcome:** A board page shows current evidence without silently writing it.

**Files to touch:**

- `tools/page/managed.ts`, `tools/plan/pr-sync-send.ts`, `tools/runtime/codex/record-status.ts` and their focused tests.

## Implementation guidance

Preserve the 2.89.0 summary and private reader during reconciliation. Reuse page, record maintenance and PR synchronization handlers.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Distinguish local page, export and queue inspection from approved record maintenance. Keep automatic observation read-only.
- [x] Require the exact open PR and head before publishing a sync. Refuse a changed head and surface pending work.
