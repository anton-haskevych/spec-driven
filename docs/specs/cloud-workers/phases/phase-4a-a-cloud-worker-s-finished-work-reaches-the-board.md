---
needs: [4]
pr: B
---

# Phase 4a — A cloud worker's finished work reaches the board

**Goal:** each tick carries what a cloud worker pushed onto the phase branch and the board, and at "done" frees the phase.

**Outcome:** what a cloud worker built is ticked, on the phase's branch and free for the next step, and no finished phase is ever built a second time.

**Files to touch:**
- skills/spec/tools/crew/rules/cloud-step.ts (new), crew/actions/carry-cloud.ts (new), crew/actions/deliver-cloud.ts (new)
- skills/spec/tools/commands/merge-back.ts, commands/doctor.ts, publish/merge-back.ts
- skills/spec/tools/commands/crew/cloud-ports.ts (new)
- skills/spec/tools/crew/actions/tick.ts, commands/crew/tick-crew.ts
- skills/spec/tools/crew/ended-work.ts, runtime/liveness.ts
- tests/simulator/, one real-git test

## Implementation guidance

Follow `technical.md` → *Carry*. First the typed results for merging back and the doctor, used by today's commands. Then the rule, as a
table over row and report. Then the actions, one step at a time through `runAction`.

The order inside a tick matters. Carrying comes before `lookAfterAll` and the settle step. The other way round, a finished worker
loses its claim before its tasks are ticked, and the same tick offers the phase again.

Phase 4 is built at the same time in another folder, so nothing here waits for a real start: a prepared branch and a made-up row are
enough. This phase owns `actions/tick.ts`, the carry and deliver actions and their simulator events. Whoever merges back second runs
both sets of simulator checks together.

`lookAfter` runs for every crew's workers and never sends work. Carrying does send, so it is an action of its own, only for the crew
that owns the worker. `crewPass` in `tick-crew.ts` is long already: its ports go into `cloud-ports.ts`.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
