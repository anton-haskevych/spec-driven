---
---

# Phase 3 · Share six execution slots fairly

**Goal:** Prevent a returning crew from taking a free place ahead of an eligible waiter across repositories.

**Outcome:** Waiting crews get a predictable turn without exceeding six workers. High effort and high risk at concurrent starts and resumes.

**Files to touch**  Start under `skills/spec/tools/` unless the path starts with `skills/`. `crew/{slot-queue,slot-store,machine-index,machine-participants,managed-run-capacity,ordinary-capacity,ordinary-recovery,reservations,reservation-transaction,independent}.ts`, `commands/crew/{readiness,launch-session,tick-refill}.ts`, `runtime/codex/{worker-message,worker-message-receipt}.ts` and `tests/{crew-shared-admission.test,crew-capacity-restart.test,crew-followup.test}.ts`.

## Implementation guidance

Use [contract 3](../technical.md#3-one-fair-queue). Reproduce an earlier waiter missing all three openings before changing selection. Validate queue policy with a fake clock first. Repeat with separate processes, two repositories and the real capacity transaction. Use a test notification port and normal rechecks until B integrates. B owns transport. C owns queue order, durable offers and redemption.

## Deliverables

The tasks are on the board: `phase tick overseers-never-stall 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Repeat the [FIFO trial](../research/2026-12-20-wave-3-isolated-experiments.md) including a worker that retains its target after verified shutdown. Expire two consecutive unused turns ahead of a responsive waiter. Crash between offer and reservation or resume writes. Expect one charge for the matching attempt and no duplicate send. Force an old reader to sample before a resume and attempt allocation after unlock. Require actual exclusion. Never expire a token that could represent an active send.

Use [the fixture map](../research/2026-12-20-craft-coordinator.md), [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep all live crews untouched during fault tests.
