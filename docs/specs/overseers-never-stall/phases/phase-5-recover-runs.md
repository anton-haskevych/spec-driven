---
---

# Phase 5 · Recover runs after interruption or transfer

**Goal:** Recover the same run and its unresolved work across process loss and changes of control.

**Outcome:** A replacement coordinator or overseer can continue without repeating work or losing an assignment. High effort with high consequences for mistaken ownership.

**Files to touch**  Start under `skills/spec/tools/` unless the path starts with `skills/`. `crew/{coordinator-process,coordinator,run-authority,slot-store,launch-recovery,worker-followup,retirement}.ts`, `commands/crew/{controller,overseer,pause,tick-retire}.ts`, `runtime/codex/{worker-message-receipt,worker-status}.ts`, `workspaces/interrupted-launch.ts` and `tests/{crew-worker-restart.test,crew-controller.test,crew-followup.test}.ts`.

## Implementation guidance

Follow [contract 5](../technical.md#5-interruption-and-compatibility) and the [merged-code audit](../research/2026-12-20-wave-4-current-main.md). Phase 1 already protects against revocation and duplicate startup. This phase adds automatic reconstruction across failures. Inject real process exit where cleanup would otherwise run. Check the next ordinary operation independently of the recovery message.

## Deliverables

The tasks are on the board: `phase tick overseers-never-stall 5 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Restart with a never-launched crew in a second repository while the machine is full. Verify it can take its first eligible turn without another foreground request. Reuse A's interrupted-write cases and C's exact attempt evidence. Do not remove a lock solely by age or treat a lost reply as a failed launch. Reproduce an older active caller during upgrade and a paused crew after a restart. A same-host successor must inherit the original work once. Preserve the current cross-host transfer restriction.

Use [the fixture map](../research/2026-12-20-craft-coordinator.md), [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep all live crews untouched during fault tests.
