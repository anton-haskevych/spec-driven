---
gate: design
---

# Phase 4 · Reliable parallel startup and crew monitoring

**Goal:** Make ordinary parallel work reliable on Claude Code and Codex. Remove repeated startup work and let the overseer notice meaningful changes without continuously rebuilding the board.

**Outcome:** Claude Code and Codex workers claim once, avoid repeated startup work and surface blockers even when notifications fail. Inventory can resume once without disrupting hosting.

## Implementation guidance

Anton approved this design on December 17, 2026. See the [implementation contract](../technical.md#4-reliable-parallel-startup-and-crew-monitoring), [investigation](../research/phase-4/2026-12-17-startup-and-feedback-recon.md) and [admission rules](../ledger/decision-ordinary-admission.md). The board holds the task IDs and approval. Preserve Phase 1's shared limit, independent work and both host paths.

Start with the failing 2.93.6 sequence in `tests/crew-ordinary-git.ts`. The CRM inventory worker received a truncated context. Its second read failed with `writer protection: workspace lease held` while the controller bound hosting's checkout. Both appeared launched. Only hosting claimed. Pause the second reservation at a deterministic boundary and enter the first worker through its actual command path. Reverse the order too. Waiting for the entire tick before starting a worker misses the bug.

### Group C implementation

Phase 4 retains the completed design gate 4.1 and its approval evidence. Each open task keeps its original ID on the shared board. Use the subphase ID to select the work and the task ID to record completion.

| Phase | Task | Needs | What to implement |
|---|---|---|---|
| [4a](phase-4a-start-independent-workers-together.md) | 4.2 | 4 | Start independent workers together |
| [4b](phase-4b-recover-a-worker-stopped-before-claiming.md) | 4.3 | 4a | Recover a worker stopped before claiming |
| [4c](phase-4c-reuse-verified-startup-work.md) | 4.4 | 4a | Reuse verified startup work |
| [4d](phase-4d-scope-claim-reads-to-the-assigned-work.md) | 4.5 | 4c | Scope claim reads to the assigned work |
| [4e](phase-4e-detect-blockers-and-verify-completion-by-polling.md) | 4.6 | 4b | Detect blockers and verify completion by polling |
| [4f](phase-4f-wake-the-wait-early-on-relevant-changes.md) | 4.7 | 4e | Wake the wait early on relevant changes |

Start with 4a. Recovery uses the verified assignment from admission, and reliable polling must recognize a recovered or held attempt before early wakeups are added. The startup and claim work can proceed independently of recovery. The shared group C lane still takes one worker at a time. Keep live inventory recovery separate from the disposable checks in 4b and follow the [release procedure](../pr-opening.md).

### Where to start

Paths under `skills/spec/tools/` unless indicated. Follow the [code map](../code-map.md) to the shared handlers.

- Assignment and exclusion · `runtime/legacy-writer.ts`, `workspaces/coordination.ts`, `crew/reservations.ts`, `crew/background-admission.ts`, `crew/independent.ts`, `crew/machine-participants.ts`.
- Startup · `commands/context.ts`, `commands/join.ts`, `commands/claim.ts`, `commands/claim-push.ts`, `board/joined-activity.ts`, `plan/read-plans.ts`.
- Feedback and close-out · `commands/crew/wait.ts`, `crew/roster.ts`, `commands/crew/tick.ts`, `commands/crew/tick-ports.ts`, `crew/ordinary-picks.ts`, `crew/close-out.ts`.
- Host bindings · `runtime/crew-host.ts`, `runtime/claude/crew.ts`, `runtime/codex/ordinary-crew.ts`, `runtime/codex/native-crew.ts`. Align `skills/spec/execute.md`, `skills/spec/oversee-crew.md` and `skills/spec/native-entry.md`.

Reuse the clock and host fixtures for policy. Spend real Git and process setup on the ordinary entry, remote claims, interruption and publication boundaries. Assert preserved state on refusals. Leave unrelated scheduler cleanup, machine fairness and controller survival outside C.

## Deliverables

The tasks are on the board: `phase tick overseer-delivery 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
