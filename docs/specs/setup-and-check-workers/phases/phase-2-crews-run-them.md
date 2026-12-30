---
work: code
code: true
---

# Phase 2 — Crews run setup and checks

**Goal:** let a crew start, follow and finish setup and check phases on this computer.

**Outcome:** Setup and checks start by themselves in the background, and the overseer can message and stop them. Risk: medium, crews pick up work they skipped before.

**Files to touch:**
- skills/spec/tools/ready/who-runs.ts (new), core/work-kind.ts, plan/phase-stage.ts, plan/revision/reasons.ts
- skills/spec/tools/crew/{pick,verify-start,release-check,read-landed-work,landed-work,ended-work,brief,cloud-brief}.ts
- skills/spec/tools/commands/crew/{start-check,not-offered,tick-selection,before-start,cloud-filling}.ts
- skills/spec/tools/crew/launch-ports.ts and crew/rules/crews.ts (`LaunchFacts`)
- skills/spec/tools/close/{gather,facts,points}.ts
- skills/spec/tools/ready/{render,release-graph}.ts
- skills/spec/tools/phases/tick.ts
- skills/spec/oversee-crew.md
- skills/spec/references/crew/{one-spec,one-spec-start,one-spec-release}.md
- skills/spec/references/{worker,without-code,phases}.md
- skills/spec/tools/tests/{lane-world,cloud-lane}.ts
- skills/spec/tools/tests/simulator/plan.ts

## Implementation guidance

The overseer was refused and opened a tab it could not control. Build the table of [who runs a kind](../technical.md#who-runs-a-kind) and replace the refusals with it, then follow one check through a crew from pick to "finished" with `tests/lane-world.ts`, and message and stop a setup worker on the way. Do it with and without a shared branch, because the probe had none. A local worker ends in `finish` and never reaches `deliverPhase`, which is the cloud's and changes in phase 6 ([technical.md](../technical.md#what-leaves)). Stop one between its last tick and `finish` too: its documents are only here then.

The cloud stays closed to these phases until phase 7, or a crew with cloud room sends a check where nothing can bring its evidence home. The words are in [design.md](../design.md#messages).

Only spec documents leave the branch. In the probe an extra file on the shared branch made the release check answer "nobody recorded who brought it in", so test the release check too. A phase that waits for a merge or deployment is only started by name.

`references/worker.md` parks anything outward today, which is most setup. Say that what the phase names is authorised. Rewrite in place, the text has little room. A `Gate:` task still parks, so test that a setup worker stops at one.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

`crew-tick-step.test.ts` expects the old refusal and changes. `tick.test.ts` pins "task phase".
