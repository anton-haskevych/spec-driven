# Phase 2 · Workers hear the corrections that concern them

**Goal:** Every worker starts with the instructions for its work and is told when one changes.

**Outcome:** you correct something once and the right workers follow it, including ones that start by themselves later. Low risk.

**Files to touch** (under `skills/spec/tools/`)

- `crew/rules/instructions.ts` (`instructionChanges`)
- `crew/actions/launch.ts`, `crew/brief.ts`, `commands/crew/tick-refill.ts`, `commands/crew/tick.ts`
- `commands/crew/note.ts`, `crew/tell-worker.ts`
- `skills/spec/oversee-crew.md`, `skills/spec/crew-brief.md`

## Implementation guidance

Follow [technical.md §4](../technical.md#4-workers). What applies to a worker is phase 1's `currentInstructions`, and who has to be told is computed from two of its answers. Don't choose again anywhere else. Sending, unconfirmed messages and workers that ended belong to `crew/tell-worker.ts`.

Workers that merge back only and babysitters get theirs through the same brief.

*Extra instructions* in `oversee-crew.md` sends Anton's words through `--note` today. Rewrite it, or corrections keep getting lost at the next refill.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
