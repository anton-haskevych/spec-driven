---
work: code
code: true
---

# Phase 1 — A place of its own

**Goal:** give every setup and check phase a branch and folder of its own that never ship.

**Outcome:** Nothing you'd notice yet. It is the base for the rest. Risk: medium, because placing folders is used by every session.

**Files to touch:**
- skills/spec/tools/pr/groups.ts and pr/phase-place.ts (new)
- skills/spec/tools/plan/tidy-holders.ts
- skills/spec/tools/trees/{naming,place,freshness,prune,prune-rules,lane-facts}.ts
- skills/spec/tools/board/tree-target.ts
- skills/spec/tools/crew/{pick,workspace-overlap}.ts
- skills/spec/tools/context/{pick-up,worker-startup}.ts

## Implementation guidance

Today a phase without code works on `feat/<spec>`, the branch of the final PR, and a session without a crew does so too. That is how scripts got among the finished work. Build the places from [technical.md](../technical.md#where-a-phase-works), then switch the readers one by one. The table of who runs a kind comes in phase 2, because `verify` refuses code that nothing uses. So do the start checks, which refuse these phases before they ask for a place. Code phases must get exactly what they get today: the existing `trees-*`, `crew-*` and `board-*` tests stay as they are. They don't cover a setup phase beside a code phase without `pr:`, so add that, with and without a shared branch.

Two ways were tried and failed: these phases in `layout.groups`, and the branch written into `edges.pr`. The base is the shared branch when there is one. The probe used main, so this part is new. Show a check that sees code of the shared branch. Crews still refuse these phases after this phase.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

A session that a person opens for such a phase gets the new place too. One that was begun in the spec's folder goes on in its own, because nothing records the old one.
