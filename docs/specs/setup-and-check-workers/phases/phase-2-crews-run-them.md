---
work: code
code: true
---

# Phase 2 — Crews run setup and checks

**Goal:** let a crew start, follow and finish setup and check phases on this computer.

**Outcome:** Setup and checks start by themselves in the background, and the overseer can message and stop them. Risk: medium, crews pick up work they skipped before.

**Files to touch:**
- skills/spec/tools/crew/{pick,verify-start,deliver-lane,release-check,read-landed-work,brief}.ts
- skills/spec/tools/commands/crew/{start-check,not-offered,tick-selection,before-start}.ts
- skills/spec/tools/close/points.ts
- skills/spec/tools/ready/release-graph.ts
- skills/spec/tools/phases/tick.ts
- skills/spec/oversee-crew.md
- skills/spec/references/crew/{one-spec,one-spec-start,one-spec-release}.md
- skills/spec/references/{worker,without-code}.md
- skills/spec/tools/tests/{lane-world,cloud-lane}.ts
- skills/spec/tools/tests/simulator/plan.ts

## Implementation guidance

The overseer was refused and opened a tab it could not control. Replace the refusals with the table of phase 1, then follow one check through a crew from pick to "finished" with `tests/lane-world.ts`. The words are in [design.md](../design.md#messages).

Only spec documents leave the branch. In the probe an extra file on the shared branch made the release check answer "nobody recorded who brought it in", so test the release check too. A phase that waits for a merge or deployment is only started by name.

`references/worker.md` parks anything outward today, which is most setup. Say that what the phase names is authorised. Rewrite in place, the text has little room.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

`crew-tick-step.test.ts` expects the old refusal and changes. `tick.test.ts` pins "task phase".
