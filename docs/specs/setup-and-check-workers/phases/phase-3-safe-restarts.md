---
work: code
code: true
---

# Phase 3 — Safe restarts

**Goal:** make a restarted setup worker look at what already happened, and stop after two tries without a finished task.

**Outcome:** A helper that broke off halfway doesn't send the same email or create the same account twice. Risk: low.

**Files to touch:**
- skills/spec/references/without-code.md
- skills/spec/tools/crew/{attempts,closed-work,prepare-worker,ended-work}.ts
- skills/spec/tools/crew/rules/crews.ts
- skills/spec/tools/commands/crew/tick-selection.ts
- skills/spec/tools/tests/simulator/

## Implementation guidance

A crew starts an unfinished phase again by itself. For code that is harmless. A setup worker may have changed something outside Git that nobody recorded. The worker notes each outside change before it makes it, and the next one reads the note first ([technical.md](../technical.md#the-workers-text)). This was designed by the council and not tried yet.

Counting is wrong in both directions today: an attempt whose commits can't be read never counts, and a saved note counts as progress ([technical.md](../technical.md#tries)).

Give the simulator an outside change that can be repeated, a note that survives the worker and a check that finds a repeat. Break the rule once on purpose and see that it notices. The simulator proves the order of steps, not that an agent follows the text.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

