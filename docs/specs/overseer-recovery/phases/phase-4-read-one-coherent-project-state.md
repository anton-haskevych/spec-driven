---
needs: []
pr: C
work: code
code: true
---

# Phase 4 · Read one coherent project state

**Goal:** Make a confirmed project observation reusable across checkouts while preserving the distinction between observed, locally saved and unknown.

**Outcome:** Two checkouts can disagree about local objects without giving crews contradictory answers about completed work.

**Files to touch:**

Start under `skills/spec/tools/` unless the path names a repository file. record/{read,ref,shared-record}.ts, sync/{fetch,round,rules,keep-current}.ts, plan/{read-plans,release-request,push-hold}.ts, commands/crew/cloud-ports.ts, tests/fake-record.ts and tests/{record-read,record-fetch-timeout,sync-round,cloud-contract}.test.ts.

## Implementation guidance

Reproduce the split between a completed task in the hub and a stale worker clone. Make ordinary crew reads and the phase writer agree on the local view. Require actual confirmation for final delivery. Keep file-only projects and offline diagnostics working. No absent tracking ref may erase a known seal. A freshness timestamp cannot certify an unobserved claim or release.

Reuse the remote listing in sync/fetch.ts. Read exact objects by the advertised IDs and retain the tracking ref's compare-and-swap and symbolic-ref protections. Never advertise an object as locally fetched solely because the hub has its documents. Skip unchanged history when the confirmed snapshot suffices. On a genuinely cold write, use a warm local object store if safely available or allow a bounded transfer without weakening short explicit deadlines. Keep full ancestry for handoff and uncertain writes. Retain successful worker observations when a board refresh fails.

Read through the existing history interface. Phase 3 owns any extensions for receipt evidence. Preserve per-watched-ref presence separately from the last known commit, following `sync/tips.ts`. A successful listing that omits a watched branch, a failed listing and an unwatched branch are distinct. Extend `tests/sync-round.test.ts` after a previously confirmed cloud tip. A newer project timestamp cannot renew that tip.

Replay an already joined review with a peer advancing the board between network calls. An existing board-only correction needs no extra clone. Exercise the existing checkout through the caller. Verify the authorized destination, base and paths against the observed remote, including a changed origin. Phase 3 owns the revision adapter and receipts. Keep project observation and transport here, independently testable through the existing Git and record interfaces. Preserve other checkouts, unrelated local commits and the document lease. Update the mid-fetch origin case in tests/record-ref.git.test.ts with a disposable local origin. Keep redirect and local movement cases protected.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Apply the [shared architecture and enforcement rules](../architecture.md) to this change. Preserve the [original recovery contract](../technical.md). Record the removed path, the surviving owner and the failure the caller test catches.
