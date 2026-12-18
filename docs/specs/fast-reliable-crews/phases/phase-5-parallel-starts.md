---
---

# Phase 5 — Prepare independent workers together

**Goal:** Independent work starts together without losing a sibling or exceeding capacity.

**Outcome:** Independent work starts together without losing a sibling or exceeding capacity. Large effort and high risk around simultaneous starts.

**Files to touch:**
- `skills/spec/tools/commands/crew/tick-refill.ts`
- `skills/spec/tools/commands/crew/launch-session.ts`
- `skills/spec/tools/commands/crew/launch.ts`
- `skills/spec/tools/crew/background-admission.ts`
- `skills/spec/tools/crew/reservation-transaction.ts`
- `skills/spec/tools/crew/managed-run-capacity.ts`
- `skills/spec/tools/crew/ordinary-recovery.ts`
- `skills/spec/tools/crew/ordinary-capacity.ts`
- `skills/spec/tools/crew/run-state.ts`
- `skills/spec/tools/tests/crew-host.test.ts`
- `skills/spec/tools/tests/crew-pickup.test.ts`
- `skills/spec/tools/tests/crew-reservation-race.test.ts`
- `skills/spec/tools/trees/place-system.ts`
- `skills/spec/tools/trees/acquire.ts`
- `skills/spec/tools/runtime/claude/crew.ts`
- `skills/spec/tools/launch/background.ts`

## Implementation guidance

Pause a controlled subprocess behind the actual Git placement and Claude send adapters and delay a native Codex reply separately. Observe the fast sibling’s durable receipt before resuming the slow operation. An asynchronous fake placement alone cannot show this. Preserve the standalone background caller in `commands/launch.ts` and independent timeouts.

Build on the verified owner and preparation boundary. Use [parallel startup](../technical.md#parallel-startup). Keep one bounded set of independent jobs. Share no mutable report buffer between workers. Preserve stable selection order in output even when completion order differs.

Use two real lanes and pause the slow preparation. The other must enter work before the pause is lifted. Prove there are still six execution slots across repositories, including uncovered work and independent claims. Recheck publication and current ownership as each result commits. A batch is not a transaction on external hosts.

Read the [brief](../product-brief.md), [incident evidence](../research/2026-12-18-wave-1-crew-evidence.md) and [fixture map](../research/2026-12-18-craft-reuse.md). Use the current code and the [technical contract](../technical.md) to verify the relevant behavior. Work one board task at a time with a failing case, the smallest change and the project’s per-commit checks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-crews 5 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The runner for bounded subprocesses is useful for I/O. Wrapping the old launch loop in Promise.all alone loses results. Refuse work on the affected lane only, unless the shared capacity itself cannot be established.
