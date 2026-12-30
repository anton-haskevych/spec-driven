---
work: code
code: true
---

# Phase 6 — Evidence comes home from the cloud

**Goal:** bring a cloud worker's evidence from its commit to the board without merging its branch.

**Outcome:** Nothing you'd notice yet: a check that runs in the cloud can finish. Risk: medium.

**Files to touch:**
- skills/spec/tools/crew/read-cloud-branch.ts
- skills/spec/tools/crew/rules/{cloud-report,cloud-step,crews}.ts
- skills/spec/tools/crew/actions/{carry-cloud,deliver-cloud}.ts
- skills/spec/tools/crew/deliver-lane.ts
- skills/spec/tools/commands/crew/{cloud-board,cloud-steps,cloud-ports}.ts
- skills/spec/tools/tests/cloud-lane.ts

## Implementation guidance

A cloud machine can only push its own branch, and a commit can't close these tasks on purpose. So the evidence travels as a note of its own, and the crew writes it on the board in the worker's name ([technical.md](../technical.md#cloud-evidence)). `passGates` in `cloud-board.ts` already ticks with written evidence.

Today a `Spec-Evidence` line sends the worker back for good ("nobody reads Spec-Evidence"). Seven places have to know it, listed in the [recon](../research/2026-12-30-wave-1-lanes-cloud-lifecycle-versions.md) and the craft note. The kind is saved with the launch since phase 2. Compare it before each tick.

`cloudLane` (`commands/crew/cloud-steps.ts`) already finds these through `assignedPlace` since phase 2. Only its test was missing. With a shared branch `deliverPhase` would wait forever ([technical.md](../technical.md#what-leaves)), and the probe had none, so test both. The cloud opens to these phases only in phase 7, so tests start one directly.

The probe's path worked end to end with `tests/cloud-lane.ts`. Its evidence text had no words of the worker, so that part is new. The words come from the commit's text, never from the note.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The real Git list is full (`REAL_GIT_CAP`). Add cases to `cloud-launch.git.test.ts`.
