---
needs: [2j]
pr: P
---

# Phase 2n — Publish a reviewed lane merge

**Goal:** Publish a reviewed lane merge.

**Outcome:** An approved merge-back can publish only the exact tested changes.

**Files to touch:**

- `tools/publish/managed-lane.ts`, `tools/runtime/codex/lane-request.ts`, `tools/runtime/codex/lane-publication.ts` and their focused tests.

## Implementation guidance

Recover the existing interrupted merge, staged parent, later edits and untracked publication file separately. Preserve original work and merge ancestry. Stop and hand back a recovery hold if the staged parent or original file layers cannot be verified.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Bind the author, incoming tips and actual gate results to the approved merge. Refuse stale tips and untrusted receipts.
- [x] Recover an unconfirmed send by reading the accepted tip before considering another push.
