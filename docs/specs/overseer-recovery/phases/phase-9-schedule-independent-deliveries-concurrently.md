---
needs: [4, 6]
same-files-as: [7, 8]
pr: H
why: {"4":"Collection needs confirmed progress and separately observed worker tips.","6":"The scheduler needs read-only worker and project observations."}
work: code
code: true
---

# Phase 9 · Schedule independent deliveries concurrently

**Goal:** Collect progress once and let each independent delivery advance without waiting for a slow worker.

**Outcome:** Three workers on one spec and two on another can finish together without a slow delivery blocking unrelated work.

**Files to touch:**

Start under `skills/spec/tools/` unless the path names a repository file. crew/actions/{tick,carry-cloud,deliver-cloud}.ts, crew/{coordinate-crews,read-cloud-branch,land-cloud,deliver-lane}.ts, commands/crew/cloud-ports.ts, sync/{fetch,cloud-tips}.ts, publish/{push,merge-back}.ts and tests/simulator/{computer,cloud-ports}.ts and tests/simulator/carrying.test.ts.

## Implementation guidance

Begin at `crew/scope.ts`, `crew/pick.ts` and `commands/crew/tick-selection.ts`. Extend `tests/simulator/plan.ts` and `computer.ts` to select across specs as well as within a named run. Keep spec identity with each phase. Use the [two admission paths](../architecture.md#scheduling-and-recovery). Preserve named ownership, limits and holds. Prove that genuinely overlapping work is still excluded.

Use the [five-worker case](../design.md#five-workers-on-two-specs). Collect all changed branch tips before expensive delivery. A missing branch must not discard other observations. Fetch missing objects in a bounded batch with per-branch recovery. Preserve every first-parent task, acknowledgement and question, including multiple commits between observations. Reuse unchanged history while revisiting unsettled work.

Before increasing concurrency, protect `publish/merge-back.ts` at the initial lane save, merge input and second save after a document snapshot. Treat a failed count as unknown. Require confirmed containment before credit or cleanup. A genuine zero is a no-op. Lose a push reply and advance the destination with a peer commit containing the first result. Preserve both without another push. Keep real divergence held.

Give the scheduler facts and return eligible operations. Execute Git and provider calls separately through existing actions. Retire the pass-wide delivered flag once per-worker turns, checkout ownership, shared branch ordering and fair resumption protect real conflicts. Avoid a second landing check only where the original evidence still covers the exact head and destination. Preserve remote leases and the shared record sender.

Run both crew configurations in the existing simulator. Delay one destination, finish the other four and observe the dependent successor. Repeat with two writes to the same branch, a changed head, a lost reply and one unreadable worker. Check branch contents and task IDs, progress while blocked and bounded work per pass. Never substitute a count of green tasks for integration proof.

Change the approved head before takeover as in the design. Use the blocked runner test in [architecture](../architecture.md#scheduling-and-recovery) to check actual progress outside the simulator.

During the blocked delivery push a second worker commit. Lose the deletion lease and fail the follow-up read. Keep the branch and its outstanding work recoverable across takeover. Reconcile the later tip before closing or marking cleanup complete. Never apply a late correction over a replacement assignment or explicit stop. Verify the first delivery occurred exactly once. Exercise the missing, unreadable and unchanged observations from phase 4 with the other four workers progressing.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 9 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Apply the [shared architecture and enforcement rules](../architecture.md) to this change. Preserve the [original recovery contract](../technical.md). Record the removed path, the surviving owner and the failure the caller test catches.
