# Phase 2 · Carry corrections to the right workers

**Goal:** Apply one current instruction consistently to new and active workers while preserving their existing duties.

**Outcome:** Workers receive corrections that apply to their assignment, including when a slot refills automatically. Unconfirmed delivery can delay that assignment while other work continues.

**Files to touch** (relative to `skills/spec/tools/`, including new modules where needed)

- `crew/overseer-instructions.ts`
- `crew/brief.ts`
- `commands/crew/launch.ts`
- `commands/crew/launch-session.ts`
- `commands/crew/tick-refill.ts`
- `runtime/codex/worker-message.ts`
- `runtime/codex/worker-message-receipt.ts`
- `runtime/claude/crew.ts`
- `tests/crew-brief.test.ts`
- `tests/crew-scheduling.test.ts`
- `tests/crew-followup.test.ts`

## Implementation guidance

Use [worker delivery](../technical.md#2-worker-delivery) and the [fixture map](../research/2026-12-21-craft-continuity.md#fixtures-to-reuse-and-gaps-to-fill). Reproduce the empty notes path through a normal refill. Observe the rendered brief at dispatch. Include one affected and one independent worker, plus a separate review responsibility. The current assignment, project rules and holds still apply.

Use the existing delivery receipt when steering an active worker. For an inaccessible Claude worker, retain pending guidance and check the next pickup or result. Do not send a second message just to check the first. Preserve strict merge-back-only assignments.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Check the latest instruction again at send. Keep unrelated text out of worker system instructions. A host acknowledgment alone cannot mark a correction applied.
