---
needs: []
pr: B
work: code
code: true
---

# Phase 3 · Revise only the work that changed

**Goal:** Preserve the reviewer's intended correction through independent changes, lost replies and upgrades.

**Outcome:** A review survives an independent completion and a lost reply without weakening protection for the work under review.

**Files to touch:**

Start under `skills/spec/tools/` unless the path names a repository file. commands/plan.ts, plan/revision/{preview,save,publication,approvals,assignments,transfer,view}.ts, phases/review-refs.ts, plan/send-first.ts, record/{write,next-group}.ts, tests/plan-revision.test.ts, review.md and references/plan-changes.md in the parent skill.

## Implementation guidance

Start with the caller replay in [the investigation](../research/2026-12-28-wave-2-coordination.md). Complete an independent task in phase 1 while adding a task to phase 2. Show the refusal, then make the same authorized request succeed once with both results intact. Keep the conflicting move and late claim examples.

Represent incoming references by owner, phase, kind, location and target. Move the pure edit, approval, identity and graph rules behind one revision decision. Return the intended operations separately from facts used to authorize them and prose used to describe them. Treat file and joined plans as inputs to that same decision. A preview has no sender. At apply, include relevant pending edits, incoming and outgoing waits, moves, release restrictions and fresh assignments. Recompute on the pinned base. A different input that changes the reviewed result needs a new decision. Preserve exact task wording, source and destination scope.

Include completion, merge, deployment, file overlap and reasons in the effects rendered by `plan/plan-diff.ts`. Exercise changing a completion wait to a merge wait and editing only a reason. The report must show the remaining prerequisite. Test claims through `claims/take-claim.ts` after the last listing but before publication. In each order one conflicting actor yields or rereads safely. Interrupt that protection and prove recovery on another computer without stealing a claim. Keep the guard in this increment.

Use the accepted result from writeRecord. Give the same revision a stable identity across object key order, keeping ordered lists significant. Read old receipts. If a later revision replaced lastRevision, reconcile reachable history and document outputs before issuing anything. Keep the original preview usable after lost responses and prevent replay when evidence is unavailable. Preserve atomic publication for coupled files.

Own edits to `plan/revision/publication.ts` here, including the authorized destination, base and paths. Verify the original publication commit even after a later push. A new preview may independently authorize identical wording. Cover both cases in the same replay. Use the [scoped history proof](../architecture.md#revision-through-the-normal-entry) for coupled output, with an intervening revision and an unavailable-history case.

For linked corrections to an existing board plan, use the revision's own enrollment check. Clarify both guides so a reviewer cannot be sent through a redundant join. Preserve actual enrollment, migration, banner repair and protected single edits. Keep reviewer reports available during recovery. Test a true conflicting deadline separately from an unrelated completion.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Apply the [shared architecture and enforcement rules](../architecture.md) to this change. Preserve the [original recovery contract](../technical.md). Record the removed path, the surviving owner and the failure the caller test catches.

The caller replay failed on whole-preview equality after another phase completed. The revised caller preserves that evidence, rejects overlapping edits and can recover the original commit after a later addition. The two host tests use simulated runners and the shared dispatcher. They retain eight report files through a successful correction and a contradictory deadline. Live hosted publication was outside this check.

Phase 5 can use the existing leaves `plan/docs/preferred-groups.ts` and `plan/docs/new-tasks.ts`. Their imports moved here so the revision and history readers avoid the scheduler and edit workflow. Phase 5 still owns cycle enforcement and task 5.1.
