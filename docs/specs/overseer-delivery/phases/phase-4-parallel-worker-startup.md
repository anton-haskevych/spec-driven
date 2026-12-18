---
gate: design
---

# Phase 4 · Reliable parallel startup and crew monitoring

**Goal:** Simplify ordinary work on both hosts. One request should survive overlapping starts, mid-work corrections and interrupted handoffs without manual bookkeeping.

**Outcome:** Independent workers claim once. A failed start or a completed session can give way to the right next worker. The overseer surfaces a real blocker once.

## Implementation guidance

Anton approved this design on December 17, 2026. See the [implementation contract](../technical.md#4-reliable-parallel-startup-and-crew-monitoring), [investigation](../research/phase-4/2026-12-17-startup-and-feedback-recon.md) and [admission rules](../ledger/decision-ordinary-admission.md). The board holds the task IDs and approval. Preserve Phase 1's shared limit, independent work and both host paths.

The original release got both CRM assignments out. Only hosting claimed. Later, a correct instruction to stop one-off AWS work made the finished hosting worker look like a stranger. Our own Phase 2 handoff was published but its unloaded chat still held a slot. Read the [evidence and business decisions](../research/phase-4/2026-12-17-worker-brief-and-recovery.md) for the case you are fixing.

### Group C implementation

Phase 4 retains design approval 4.1. Anton’s subsequent direction sets the priority below. Remove unnecessary actions from the ordinary path as part of each change. Keep one group C worker at a time. A second eligible worker can implement [Phase 3](phase-3-check-readiness.md) in B. Read the live board before assuming a slot or lane is available.

| Priority | Phase | Task | Needs | Simplification |
|---|---|---|---|---|
| 1 | [4a](phase-4a-start-independent-workers-together.md) | 4.2 | 4 | Let unrelated starts overlap without weakening ownership. |
| 2 | [4b](phase-4b-recover-a-worker-stopped-before-claiming.md) | 4.3 | 4a | Recover inside the existing tick. Remove single-message and archive requirements. |
| 3 | [4e](phase-4e-detect-blockers-and-verify-completion-by-polling.md) | 4.6, 4.7 | 4b | Wait once. Detect blockers and verify completion with polling alone. |
| 4 | [4c](phase-4c-reuse-verified-startup-work.md) | 4.4 | 4a | Deliver the relevant context once and reuse verified setup. |
| 5 | [4d](phase-4d-scope-claim-reads-to-the-assigned-work.md) | 4.5 | 4c | Avoid building the display or scanning other workers for a local decision. |

The saved preference places 4e before 4c when both can run. If recovery is blocked and the lane is genuinely free, 4c can still proceed. The dependency graph expresses only required inputs. Keep 3 eligible independently of C and recheck shared selection and close-out behavior after merging the lanes.

[4f](phase-4f-wake-the-wait-early-on-relevant-changes.md) is deferred. Its polling obligations moved to 4e under their existing task ID. No event subscriptions, timed approval or additional release condition. Exercise recovery in disposable projects. Live acceptance has its own [release boundary](../pr-opening.md).

### Where to start

Paths under `skills/spec/tools/` unless indicated. Follow the [code map](../code-map.md) to the shared handlers.

- Assignment and exclusion · `runtime/legacy-writer.ts`, `workspaces/coordination.ts`, `crew/reservations.ts`, `crew/background-admission.ts`, `crew/independent.ts`, `crew/machine-participants.ts`.
- Startup · `commands/context.ts`, `commands/join.ts`, `commands/claim.ts`, `commands/claim-push.ts`, `board/joined-activity.ts`, `plan/read-plans.ts`.
- Feedback and close-out · `commands/crew/wait.ts`, `crew/roster.ts`, `commands/crew/tick.ts`, `commands/crew/tick-ports.ts`, `crew/ordinary-picks.ts`, `crew/close-out.ts`.
- Host bindings · `runtime/crew-host.ts`, `runtime/claude/crew.ts`, `runtime/codex/ordinary-crew.ts`, `runtime/codex/native-crew.ts`. Align `skills/spec/execute.md`, `skills/spec/oversee-crew.md` and `skills/spec/native-entry.md`.

Reuse the clock and host fixtures for policy. Spend real Git and process setup on the ordinary entry, remote claims, interruption and publication boundaries. Assert preserved state on refusals. Leave unrelated scheduler cleanup, machine fairness and controller survival outside C.

## Deliverables

The board holds the completed approval. Record implementation against each subphase and its original task ID. Never tick the design gate again.
