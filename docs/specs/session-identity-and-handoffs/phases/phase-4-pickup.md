---
---

# Phase 4 · Resume the right work on either computer

**Goal:** Show the correct person's work and preserve the difference between continuing and taking over.

**Outcome:** You see what the last person left and keep your choice to continue or take over. Moderate effort. Incorrect matching can hide work or interrupt a routine handoff.

**Files to touch** under `skills/spec/tools/` unless noted

- commands/context.ts, context/pick-up.ts, context/last-sign.ts, context/last-work.ts and context/saved-edits.ts
- commands/claim.ts, commands/take-claim.ts, crew/assignment.ts and commands/crew/arriving-worker.ts
- tests/arriving-worker.test.ts, tests/context-command.test.ts, tests/last-work.test.ts and tests/handover.git.test.ts

## Implementation guidance

Follow [the handover decision](../../fast-spec-operations/technical.md#L273). Preserve branch refresh, pending questions, phase choice and a single offer to restore saved edits. Carry the observer's reference and machine through pickup. Test equal native IDs across apps, sources and machines. Keep an available saved copy visible when only the summary is excluded.

Exercise each recent phase signal alone, just inside the hour and at the boundary. Include an unrelated stamp, a person insisting and an unobservable local holder. Check both flag positions through `dispatchWithCrews`. Refusal must leave claims and slots intact.

Compare pickup advice with claim behavior for a recent holder tick followed by another author's note, an old action delivered now by a different sender, and a file-backed holder note followed by somebody else's branch commit. Keep the original action time and the explicit override in each applicable case.

Extend the existing two-machine case for actual branch and saved-copy transfer. Run `bun test ./skills/spec/tools/tests/handover.git.test.ts` once. Use fakes for timing and authorization differences.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Coordinate changes to the context pack with workflow-context. Keep the separate rules for changing an overseer.
