# Phase 2 — Tasks are ticked from a worker's commits

**Goal:** one function turns the commits of a cloud worker into ticks and a state, and a tick can name its commit.

**Outcome:** nothing you'd notice yet; it is the part that keeps a finished phase from being built a second time.

**Files to touch:**
- skills/spec/tools/crew/cloud-report.ts (new)
- skills/spec/tools/plan/record-tick.ts, commands/phase/
- one real-git test

## Implementation guidance

Follow `technical.md` → *Commit notes* and *crew/cloud-report.ts*. Pure first, with a table of cases, then the tick.

A tick gets the commit and branch as input. Without them it behaves as today. The push step already accepts a commit that is on
origin, so nothing new is needed there.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
