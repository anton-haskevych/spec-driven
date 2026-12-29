---
needs: []
same-files-as: [7]
pr: G
work: code
code: true
---

# Phase 8 · Isolate workspace and launch failures

**Goal:** Keep one uncertain workspace or unsent launch from stopping unrelated workers.

**Outcome:** A slow unrelated folder or a proven pre-send failure cannot strand eligible assignments.

**Files to touch:**

Start under `skills/spec/tools/` unless the path names a repository file. board/folder-look.ts, workspaces/{scan,folder-store,folder-rules}.ts, hub/change.ts, claims/world.ts, commands/crew/{start-check,second-look}.ts, crew/rules/{cloud-destination,worker-life}.ts, crew/closed-work.ts and tests/{cloud-refills,simulator/cloud-launch}.test.ts.

## Implementation guidance

Start with the shared scan deadline and partial writes to the folder cache. Do not attribute a timeout to the last named folder without evidence. Share compatible observations, restrict status and history work to relevant paths, preserve newer observations and evict only after verified removal. A failed read does not establish an empty folder. Keep an unknown potential overlap blocked, with a precise reason.

Use the launch action's persisted state, provider and claim to distinguish a request that was never issued from one whose reply was lost. An absent sentAt alone is insufficient. Reconcile the destination branch and claim before resuming the same bound profile. Keep a deliberate refusal, ambiguous issue or provider restriction held. Do not create a second session, silently switch providers or apply a new worker cap. Route a safe resumption through phase 7’s checkout and dispatch decision after the scan. Keep the save-before-issue boundary in `crew/actions/launch.ts`.

Control the order of two scans and let the older one time out. The newer result must survive. Exercise an independent and an overlapping launch plus an unavailable host. Require the unaffected launch to proceed, and require evidence before resuming the other.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 8 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Apply the [shared architecture and enforcement rules](../architecture.md) to this change. Preserve the [original recovery contract](../technical.md). Record the removed path, the surviving owner and the failure the caller test catches.
