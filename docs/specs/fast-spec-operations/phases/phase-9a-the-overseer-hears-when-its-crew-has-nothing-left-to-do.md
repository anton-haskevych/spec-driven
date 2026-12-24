---
needs: [9]
pr: F
---

# Phase 9a — The overseer hears when its crew has nothing left to do

**Goal:** When the last worker of a crew has ended and nothing new starts, its overseer is woken within seconds and told what comes next.

**Outcome:** you no longer have to ask an overseer whether its worker is finished. Low risk: one more reason for a wait to end.

**Files to touch** (under `skills/spec/tools/`):
- `crew/rules/heard.ts`, `commands/crew/tick-crew.ts`, `commands/crew/wait-crew.ts`
- `skills/spec/oversee-crew.md` (what ends a wait)

## Implementation guidance

While routine scheduling is on, `crew wait` ends only on `news`. `hear` sets that for new `open` lines and for changed reviews. A worker that left is in `left`, which a background tick keeps for the overseer's next tick but never counts as news. That is right while the next worker starts by itself. It is wrong when nothing starts, because then the next step is the overseer's.

It happened on December 23, 2026. Phase 8a ended at 16:44. Phases 10 to 12 were held by questions the crew itself had saved, and no release had been asked for. The wait stayed silent until Anton asked at 16:56.

Decide it in the plain function, from what the background tick knows: nobody is out, nothing started, and the crew isn't finished. Say it once per standstill.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
