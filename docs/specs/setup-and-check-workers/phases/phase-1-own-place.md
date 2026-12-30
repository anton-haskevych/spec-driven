---
work: code
code: true
---

# Phase 1 — A place of its own

**Goal:** give every setup and check phase a branch and folder of its own that never ship, and one table that says who runs a kind.

**Outcome:** Nothing you'd notice yet. It is the base for the rest. Risk: medium, because placing folders is used by every session.

**Files to touch:**
- skills/spec/tools/core/work-kind.ts
- skills/spec/tools/pr/ (new lookup beside lane.ts)
- skills/spec/tools/trees/{naming,place,prune-rules}.ts
- skills/spec/tools/board/tree-target.ts
- skills/spec/tools/crew/{pick,verify-start,workspace-overlap}.ts
- skills/spec/tools/commands/crew/start-check.ts
- skills/spec/tools/context/{pick-up,worker-startup}.ts

## Implementation guidance

Today a phase without code works on `feat/<spec>`, the branch of the final PR, and a session without a crew does so too. That is how scripts got among the finished work. Build the table and the lookup from [technical.md](../technical.md#where-a-phase-works), then switch its readers one by one. Code phases must get exactly what they get today: the existing `trees-*`, `crew-*` and `board-*` tests stay as they are.

Two ways were tried and failed: these phases in `layout.groups`, and the branch written into `edges.pr`. The base is the shared branch when there is one. The probe used main, so this part is new. Crews still refuse these phases after this phase.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

A session that a person opens for such a phase gets the new place too. A phase with a hand-off keeps its folder.
