---
---

# Phase 3 · Keep the original author through retries

**Goal:** Give the local view and the sender the same answer about who made a change.

**Outcome:** Changes reach the team once under the right author, or stay recoverable with a reason. Moderate effort. A contradictory change could hide or delay valid work.

**Files to touch** under `skills/spec/tools/` unless noted

- plan/record-tick.ts, commands/join-from-tree.ts, plan/intents.ts, plan/ops/tick.ts and record/save-change.ts
- record/with-unsent.ts, record/next-group.ts, record/unsent.ts, sync/send.ts, sync/sender-ports.ts, commands/record.ts and old-files/
- tests/unsent-changes.test.ts, tests/with-unsent.test.ts, tests/old-files/claims-and-changes.test.ts and tests/simulator/persons-computer.ts

## Implementation guidance

Follow [the recovery findings](../research/2026-12-25-wave-2-recovery.md) and [saved-change contract](../technical.md#3-save-once-and-replay-as-the-original-writer). Derive task authors from the actor. Preserve direct join, historical landing detection, ownership checks from phase 2 and marker reconciliation.

Inject disagreements among the outer actor, task author, native ID and stamp. Verify the visible board, branch callback, stamp, local original, notice and marker. Use production `sendPlanning` with a recording port. Include a waiting path, correct old session-only tick, lost reply, a different sender and a concurrent unrelated change. Recover through normal correction without manual queue repair. Check current and older workers together during migration.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Reuse phase 1's local conflict recovery and keep its note format and writer protection. Verify malformed author data cannot replace the row ID or marker and cause disposal of another edit. Do not disguise an identity conflict as a board hold. Held changes can allow a claim to go back.
