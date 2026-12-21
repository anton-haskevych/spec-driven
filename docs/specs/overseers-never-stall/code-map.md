# Code map for Overseers Never Stall

Use [the technical contract](technical.md) and phase instructions for the initial touch list. Record load-bearing files as implementation proceeds.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `commands/crew/monitor-batch.ts` | One blocking reader per compatible source in a sweep | phase 6 |
| `crew/monitor-status.ts`, `commands/crew/monitor-status.ts` | Last checked sources, deadlines and verified capacity reporting | phase 6 |
| `commands/crew/tick-{result,notices}.ts`, `crew/decisions.ts` | Typed scheduling outcomes, owner delivery and retry evidence | phase 4 |
| `tests/crew-scheduling.test.ts` | Board and named passes, pending decisions and quiet roster changes | phase 4 |
| `crew/slot-{queue,store,admission,recheck}.ts` | FIFO policy, persisted turns, exact redemption and capacity wakes | phase 3 |
| `crew/{capacity-lock,resume-admission}.ts` | Exclude stale allocators and count a resumed execution once | phase 3 |
| `tests/crew-slot-race.test.ts`, `tests/slot-contender.ts` | Two repositories, both host identities and process interruptions | phase 3 |
| `crew/coordinator-process.ts`, `crew/coordinator.ts` | Child confirmation and per-run scheduling | phase 1 |
| `commands/crew/coordinator-{start,main}.ts`, `scheduled-tick.ts` | Enrollment, clock entry and restricted dispatch | phase 1 |
| `crew/run-authority.ts`, `commands/crew/launch-admission.ts` | Delegation, pause identity and single attempt | phase 1 |
| `runtime/codex/scheduled-crew.ts` | Explicit daemon binding and run worker inventory | phase 1 |
| `commands/crew/tick-selection.ts` | Shared selection and placement revalidation | phase 1 |
| `claims/crew-lock.ts`, `workspaces/pass-writer.ts`, `crew/launch-withdrawal.ts` | Interrupted acquisition, writer and non-send evidence | phase 1 |
| `crew/wait-{scope,pr,signals}.ts` | Evaluated watch set, held reviews and directory notifications | phase 2 |
| `runtime/codex/worker-signals.ts`, `runtime/claude/job-signals.ts` | Read-only status and job adapters | phase 2 |
| `commands/crew/coordinator-signals.ts` | Bind listeners and sample the verified grant in the child | phase 2 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `commands/crew/{coordinator-main,coordinator-signals,scheduled-tick}.ts`, `crew/{coordinator,coordinator-process,wait-loop,wait-signals}.ts` | Separate shared observations from scheduling and report source health | [Monitoring proof](research/phase-6/2026-12-20-6.1-results.md) |
| `commands/crew/{readiness,overseer}.ts`, `crew/slot-queue.ts` | Project current FIFO rank without changing the queue | [Admission](ledger/decision-admission-fence.md) |
| `crew/coordinator{,-process}.ts`, `commands/crew/coordinator-{main,start}.ts`, `commands/crew/wait.ts`, `claims/crew-lock.ts` | Supervise and re-establish the current coordinator after interruption | [Phase 5](research/phase-5/2026-12-20-5.1-results.md) |
| `core/session-state.ts`, `crew/{run-authority,slot-admission}.ts`, `commands/crew/{controller,pause}.ts` | Preserve a verified replacement and withdraw stale turns | [Run witness](ledger/decision-run-witness.md) |
| `commands/crew/scheduled-tick.ts`, `runtime/codex/{ordinary-crew,scheduled-crew,worker-message,worker-message-receipt}.ts`, `workspaces/pass-writer.ts` | Reconcile exact messages under current authority | [Attempt identity](ledger/principle-attempt-identity.md) |
| `tests/crew-{controller,coordinator,followup}.test.ts`, `tests/crew-message-fixture.ts` | Process loss, run replacement and send counts | [Phase 5](research/phase-5/2026-12-20-5.1-results.md) |
| `commands/crew/{coordinator-start,scheduled-tick,tick,tick-refill}.ts` | Confirm routine grants before admission and serialize through placement | [Phase evidence](research/phase-4/2026-12-20-4.1-results.md) |
| `crew/{coordinator,slot-recheck,wait-project}.ts` | Recheck missed offers and keep owner waits separate from scheduling | [Handled facts](ledger/principle-handled-facts.md) |
| `crew/{managed-run-capacity,reservations,ordinary-recovery,independent}.ts` | Check room again before starting or releasing a worker | [Admission](ledger/decision-admission-fence.md) |
| `runtime/codex/worker-message{,-receipt}.ts` | Use message evidence to settle a resume | [Identity](ledger/principle-attempt-identity.md) |
| `workspaces/pass-writer.ts`, `runtime/legacy-writer.ts` | Recover interrupted foreground preparations | [Trial](research/phase-3/2026-12-20-3.1-results.md) |
| `commands/crew/{controller,pause,launch-control}.ts` | Serialize control and refuse revoked sends | [Run witness](ledger/decision-run-witness.md) |
| `commands/crew/{tick,tick-ports,tick-refill,launch-session,targeted-launch}.ts` | Select once and recheck the exact reservation before sending | [Scheduling pass](ledger/decision-delegated-pass.md) |
| `crew/{background-admission,launch-recovery,retirement}.ts` | Keep the charge until the original outcome is proved | [Unsent root](ledger/gotcha-unsent-root.md) |
| `crew/{machine-index,background-enrollment,managed-run-capacity}.ts` | Recover before rejecting an interrupted membership change | [Enrollment](ledger/gotcha-machine-enrollment.md) |
| `board/{inputs,load}.ts`, `claims/held.ts`, `pr/{gh-lists,checks/rollup}.ts` | Keep claim versions and held review identity | [Handled facts](ledger/principle-handled-facts.md) |
| `crew/wait-{board,local,project,loop}.ts`, `commands/crew/wait.ts` | Compare scoped evidence and retain independent deadlines | [Handled facts](ledger/principle-handled-facts.md) |
| `crew/coordinator{,-process}.ts`, `commands/crew/{coordinator-main,scheduled-tick}.ts` | Coalesce hints under current grants and retain the scheduling checks | [Phase evidence](research/phase-2/2026-12-20-2.1-results.md) |

## Callers to verify before editing

These paths are review references. Add actual edits to the tables above during execution. Paths start at `skills/spec/tools/`.

- **A and D.** Follow `commands/crew/overseer.ts` and `pause.ts` through `tick.ts`, `tick-ports.ts`, `tick-refill.ts`, `launch-control.ts` and `launch-session.ts`. Check `board/load.ts` for writes before scope filtering. Keep adapter wiring outside `crew/` under `tests/runtime-boundaries.test.ts`.
- **A and E.** Trace `runtime/legacy-writer.ts`, `workspaces/interrupted-launch.ts`, `runtime/codex/native-crew.ts` and `runtime/codex/worker-start-native.ts` through `crew/launch-recovery.ts` and `crew/launch-receipt.ts`. Check `runtime/writer-state.ts` for strict directory reads.
- **A, C and E.** Trace `crew/background-enrollment.ts`, `crew/machine-index.ts`, `crew/managed-run-capacity.ts`, `crew/reservation-transaction.ts` and `claims/atomic-file.ts`. Compare `crew/independent.ts` and `runtime/codex/worker-message-receipt.ts` for other starts.
- **B and F.** Follow `crew/wait-project.ts`, `crew/wait-board.ts` and `crew/wait-state.ts` from the scheduling decision to the next observation.

## External references

- [Codex status broadcasts](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server/src/thread_status.rs#L805-L826)
- [Codex hooks](https://learn.chatgpt.com/docs/hooks)
- [Claude Code hooks](https://code.claude.com/docs/en/hooks)
- [Local experiment results](research/2026-12-20-wave-3-isolated-experiments.md)
- [Merged-code audit](research/2026-12-20-wave-4-current-main.md)
