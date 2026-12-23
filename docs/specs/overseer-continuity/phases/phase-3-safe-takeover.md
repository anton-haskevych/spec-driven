# Phase 3 · Preserve stops and recover interrupted switches

**Goal:** Make ordinary handoffs safe first and provide a shared, recoverable transfer for the two host integrations.

**Outcome:** A pause survives a change of overseer, and a failed switch can recover without repeating work. A missing acknowledgment may leave a specific action waiting for evidence.

**Files to touch** (relative to `skills/spec/tools/`, including new modules where needed)

- `crew/overseer-rotation.ts`
- `crew/rotation-recovery.ts`
- `crew/run-authority.ts`
- `crew/coordinator.ts`
- `crew/slot-admission.ts`
- `commands/crew.ts`
- `commands/crew/controller.ts`
- `commands/crew/overseer.ts`
- `commands/crew/pause.ts`
- `commands/crew/launch-control.ts`
- `commands/crew/coordinator-start.ts`
- `commands/crew/scheduled-tick.ts`
- `runtime/crew-host.ts`
- `runtime/codex/crew-request.ts`
- `tests/crew-controller.test.ts`
- `tests/crew-coordinator.test.ts`
- `tests/crew-overseer-rotation.test.ts`

## Implementation guidance

Start with the [pending-pause reproduction](../research/2026-12-21-wave-1-crew-lifecycle.md#ownership-and-the-first-action) against the current transfer path. Force the interleaving with controlled reads. Verify that the accepted pause survives a new owner and blocks the next send. Check that a later authorized resume succeeds. Preserve manual replacement rules, including explicit cross-app handoff.

Implement [the transfer contract](../technical.md#4-atomic-transfer-and-recovery) behind ordinary owner validation. Keep the recovery observation eligible when the routine grant goes away. A pending switch can never authorize a worker. Use [the pressure decision](../technical.md#3-when-to-switch) with typed host observations. A host with no verified automatic launch path retains ordinary manual pickup. Update the shared lifecycle in repository `skills/spec/SKILL.md` and `skills/spec/oversee-crew.md`. Reserve host-specific wiring for the remaining phases.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Give the next owners one shared interface, fixture and behavior contract. Preserve the existing queue and settlement rules. Never invoke a host launch while holding a controller lock.
