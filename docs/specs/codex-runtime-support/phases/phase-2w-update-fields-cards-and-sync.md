---
needs: []
pr: O
---

# Phase 2w — Apply requested fields, cards and sync once

**Goal:** Separate observation from an explicit field, card or synchronization request.

**Outcome:** Authorized edits and record or PR synchronization proceed once. Reading a page, board or status never publishes changes.

**Files to touch:**

- `tools/runtime/codex/{coordination-request,field-command,field-request-preview,card-source-request,record-sync,pr-sync-request}.ts` and shared field, card, queue and PR writers.

## Implementation guidance

Follow ordinary request paths through the selected record and operation. Preserve explicit scope for owner, focus, ship, card state, conflict resolution, drops and destination changes. Coordinate card capture with 4j and shared board dispatch with 2u and 2v.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group O acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Verify one attributed effect per explicit field or card edit and authorized sync. Check exact queue item, source, PR identity, head, base, lease and readback where applicable. No confirmation code or repetition.
- [x] Prove observational routes make no writes or outbox replay. Hold drift, uncertain sends and absent authority. Retain queued work, preserve real choices and reconcile once without publishing a different change.
