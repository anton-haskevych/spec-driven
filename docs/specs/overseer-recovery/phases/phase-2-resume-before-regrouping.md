---
work: code
code: true
---

# Phase 2 · Resume before regrouping

**Goal:** Recognize unfinished shared delivery on resume and route it through the verified continuation from phase 1 before the overseer changes the plan.

**Outcome:** The crew keeps useful review groups after an earlier batch ships. It checks the previous delivery first and leaves uncertain or independent work intact.

**Files to touch:**

Under `skills/spec/tools/` start with `commands/crew/crew-board.ts`, `commands/crew/delivery.ts`, `crew/release-check.ts` and the continuation caller from phase 1. Check `plan/lane-delivery.ts` and `crew/deliver-lane.ts` against `plan/ops/continue-branch.ts`. Extend `tests/release-schedule.test.ts` and `tests/release-contents.git.test.ts` where the behavior crosses the Git boundary. Update `skills/spec/references/crew/one-spec.md` for the earlier cue.

## Implementation guidance

Read the [pre-revision replay](../research/2026-12-27-wave-1-recovery.md) and [fixture constraints](../research/2026-12-27-craft-crew.md). Start with a named crew that has survived its previous merge. Leave one group unfinished, one assigned, and one finished after the merge. Include an independent group. Show where current delivery filtering hides the continuation.

Apply [the early check](../technical.md#3-recognize-the-next-batch-early) before advising regrouping or removal of a dependency. A report may suggest checking the previous layout. Only verified evidence permits recreating it. Keep the normal requested-release path first. No network scan per group, additional dispatcher or background publication. Exercise both tick modes with a free slot before the notice reaches the overseer. Protect the reused lane in selection and `commands/crew/cloud-steps.ts`. Share the plan history reader with handoff.

Extend `tests/release-credit.test.ts` for a legacy merged group without membership. One demonstrably later commit outside the PR must keep the lane open even when every box is ticked. Reuse coverage, merge timing and containment in `plan/delivery-history.ts`. An unread commit remains unknown. Preserve the historical bare-task case where no contrary evidence exists. Require agreement from scheduling, direct continuation, handoff and completion.

Run the [two starting states](../technical.md#verification) through the ordinary workflow. Use synthetic fixtures, an isolated local origin and simulated providers. Compare group names, dependencies, assignments, review policy and counts of side effects before and after. Protect independent-mode, already-complete, paused and closed-without-merge cases. Capture the agent’s response separately from the caller assertions.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Run focused unit tests and the affected `bun test ./skills/spec/tools/tests/release-contents.git.test.ts` cases for the final candidate. In the handoff, distinguish the local replay from any actual hosted run. No real cloud start, deployment or merge is required to complete this phase.

## Evidence for later phases

The [two isolated replays](../research/phase-2/2026-12-29-cloud-replay.md)
each produced one verified successor and one handoff. The delayed case kept
the same worker. The early case used the configured cloud refill after
continuation. Both simulated reviews remained held. The same note separates
fresh agent actions from caller tests and describes the limits of the replay.
