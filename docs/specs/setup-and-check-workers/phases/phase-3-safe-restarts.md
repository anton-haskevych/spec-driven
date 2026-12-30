---
work: code
code: true
---

# Phase 3 — Safe restarts

**Goal:** make a restarted setup worker look at what already happened, and stop after two tries without a finished task.

**Outcome:** The helper that takes over looks first what already happened and asks when it can't tell, so the same email isn't sent twice. Risk: medium, because it rests on an agent following its text.

**Files to touch:**
- skills/spec/references/without-code.md
- skills/spec/tools/crew/{attempts,closed-work,prepare-worker,ended-work,worker-ports,finished-work}.ts
- skills/spec/tools/crew/rules/crews.ts
- skills/spec/tools/commands/crew/tick-selection.ts
- skills/spec/tools/tests/simulator/

## Implementation guidance

A crew starts an unfinished phase again by itself. For code that is harmless. A setup worker may have changed something outside Git that nobody recorded. The worker notes each outside change before it makes it, and the next one reads the note first ([technical.md](../technical.md#the-workers-text)). This was designed by the council and not tried yet.

Phase 2 saved the kind with each launch, and the board has the time of every tick. Counting is wrong in three ways today: a task finished before the first try counts as its progress, an attempt whose commits can't be read never counts, and a saved note counts as progress ([technical.md](../technical.md#tries)).

Give the simulator an outside change that can be repeated, a note that survives the worker and a check that finds a repeat. Break the rule once on purpose and see that it notices. The simulator proves that the note arrives and the crew stops, not that an agent follows the text. The agent test of phase 4 shows that.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

