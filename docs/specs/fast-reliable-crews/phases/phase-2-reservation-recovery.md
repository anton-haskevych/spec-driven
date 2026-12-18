---
---

# Phase 2 — Release failed starts and let unrelated edits proceed

**Goal:** A plan edit no longer strands an unrelated worker slot.

**Outcome:** A plan edit no longer strands an unrelated worker slot. Medium effort and high risk if a lost reply causes a duplicate.

**Files to touch:**
- `skills/spec/tools/commands/crew/launch-session.ts`
- `skills/spec/tools/commands/crew/tick-refill.ts`
- `skills/spec/tools/crew/background-admission.ts`
- `skills/spec/tools/crew/reservation-transaction.ts`
- `skills/spec/tools/crew/reservations.ts`
- `skills/spec/tools/crew/pickup-scope.ts`
- `skills/spec/tools/crew/ordinary-picks.ts`
- `skills/spec/tools/runtime/legacy-writer.ts`
- `skills/spec/tools/workspaces/coordination.ts`
- `skills/spec/tools/commands/phase/args.ts`
- `skills/spec/tools/commands/phase/set.ts`
- `skills/spec/tools/tests/crew-pickup.test.ts`
- `skills/spec/tools/tests/crew-ordinary-holds.test.ts`
- `skills/spec/tools/tests/crew-ordinary-capacity.test.ts`
- `skills/spec/tools/tests/legacy-writer.test.ts`
- `skills/spec/tools/commands/crew/launch.ts`
- `skills/spec/tools/tests/interrupted-pickup-lease.test.ts`

## Implementation guidance

Exercise targeted eligibility with a saved resumption, a file park with an answer and a completed group with and without a current review request. For abrupt loss use a disposable launcher stopped outside normal cleanup. Leave its actual writer marker present. Prove the next tick can recover and readmit while a replaced marker, live child or possible send stays protected.

Reproduce Lead Alerts phase 14 while Website Posts stays inside the actual phase edit. Use barriers, reverse the order and force failure before dispatch. Derive the change footprint from parsed targets. Keep unknown effects conservative. Compare the expected row even when no replacement row exists.

Follow [launch and admission](../technical.md#launch-and-admission). Separate preparation from the irreversible send so this phase ships with one-at-a-time scheduling and exposes reusable steps. Keep both hosts' current launch and receipt routes. Test the controller disappearing before bind, after intent and after a host response. Keep a changed checkout untouched.

Read the [brief](../product-brief.md), [incident evidence](../research/2026-12-18-wave-1-crew-evidence.md) and [fixture map](../research/2026-12-18-craft-reuse.md). Use the current code and the [technical contract](../technical.md) to verify the relevant behavior. Work one board task at a time with a failing case, the smallest change and the project’s per-commit checks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-crews 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

A missing answer does not free a slot. Success means crossing a paused unrelated write, not sleeping until the write ends. No global retry policy or expiry timer.
