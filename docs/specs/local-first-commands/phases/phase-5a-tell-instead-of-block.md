---
needs: []
pr: H
work: code
code: true
---

# Phase 5a — Tell instead of block

**Goal:** A plan change goes through while somebody works on the phase, takes no locks, and whoever works there is told.

**Outcome:** Changing a plan stops failing on locks and saves in a few seconds, before the larger change in phase 6. A worker whose phase changed hears it and decides. Low cost.

**Files to touch:**
- `skills/spec/tools/plan/revision/{preview,save,authority,assignments}.ts`
- `skills/spec/tools/plan/plan-diff.ts`
- `skills/spec/tools/publish/revision.ts`
- `skills/spec/tools/claims/revision-claim.ts`
- `skills/spec/tools/sessions/{news-rules,board-now}.ts`
- `skills/spec/tools/tests/simulator/news.test.ts`
- `skills/spec/oversee-crew.md`
- `skills/spec/references/crew/one-spec.md`
- `skills/spec/references/crew/dead-ends.md`

## Implementation guidance

Read [Telling instead of blocking](../technical.md#telling-instead-of-blocking). It needs nothing from the other phases.

**Tell, don't block.** Anton: "I would much rather prefer to notify workers that something happened [...] rather than just blocking something." So the temporary locks go, and so does the refusal to change a phase somebody works on. Without locks a change without new phases pushes one ref and runs no hooks.

Once the refusal is gone, news is the only thing that tells a worker. It misses the title, the outcome, the kind, the gate and which sort of wait changed. Close that first, with cases in the simulator.

`references/crew/dead-ends.md` still says "Hand off assigned phases first". That goes too.

`publishedRevision` stays, because older versions can still leave such a marker.

**Overseers talk freely.** `oversee-crew.md` says to write to another overseer only for a conflict, dependency, incident or handover. Anton called such a limit "overly strict". Say instead that status is on the board and that they can write to each other whenever it helps.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
