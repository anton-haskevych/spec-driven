# Phase 6 — Delete the old repairs

**Goal:** remove each one-off recovery path after its original incident passes on the new path.

**Outcome:** nothing you'd notice, there is less code to break and fewer rules for agents to follow · 62 lines of tools, since most of the planned 200 to 300 went in phase 4 · low risk, one repair at a time.

**Files to touch:**
- `skills/spec/tools/crew/pruned-execution.ts`, `crew/launch-recovery.ts`, `crew/launch-withdrawal.ts`, `crew/launch-receipt.ts`
- `skills/spec/tools/crew/retirement.ts`, `crew/independent.ts`, `crew/short-command.ts`, `commands/crew/check.ts`, `commands/crew/tick.ts`
- `skills/spec/oversee-crew.md` (§3 is the crew lifecycle guide), `skills/spec/native-entry.md`

## Implementation guidance

For each repair: run its original replay on the new path, move any assertion about a competing owner or a live child, then delete the code, its flag, its test and its guidance in one commit. If the replay fails, the repair stays and the reason goes in the ledger.

These stay, normal work uses them: `crew/ordinary-recovery.ts`, `crew/claim-recovery.ts`, `crew/pickup-evidence.ts`, `appendReceipt` in `crew/launch-receipt.ts`, and `interruptedRetirement` with the closing journal in `crew/retirement.ts`.

`oversee-crew.md` tells agents to "preserve" and "reconcile" in many places. Keep those lines only where a hold is still real, and give each a next step.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- The deletion table with callers and replays is in the wave 2 research. What stayed and why is in `ledger/decision-launch-repairs-that-stay.md`.
- Runs written by older versions can still contain a `Closing worker` section. Read it until no supported version writes it.
