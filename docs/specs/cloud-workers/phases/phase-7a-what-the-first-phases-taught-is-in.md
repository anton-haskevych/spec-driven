---
needs: [6a, 7]
pr: C
---

# Phase 7a — What the first phases taught is in

**Goal:** what the first three phases showed is in the crew that fills the cloud by itself, and PR C goes out.

**Outcome:** a crew fills the cloud by itself only after your own first phases there showed that it can.

**Files to touch:**
- skills/spec/tools/commands/crew/tick-selection.ts, crew/pick.ts, and whatever `research/phase-6/` and `research/phase-6a/` name
- skills/spec/oversee-crew.md

## Implementation guidance

Short on purpose. It exists so that phase 7 can be built during the trial and still ships after it. Read the results, and for each
surprise either change phase 7's rules, with a rule test, or say in one line why it doesn't concern a crew that starts by itself.
Nothing to change: tick it with that.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
