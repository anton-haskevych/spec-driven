# Code map

Paths below start at `skills/spec/tools/`.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `crew/ordinary-capacity.ts` | Count uncovered executions and reservations, separately from historical holds | 1, 4h |
| `crew/ordinary-recovery.ts`, `runtime/codex/worker-capacity.ts` | Check exact shutdown evidence on capacity refusal and retry locked admission | 4h |
| `tests/crew-capacity-restart.test.ts` | Replay the six old assignments and guard replacements across projects | 4h |
| `crew/independent.ts` | Reserve targeted starts and connect standalone claims to release | 1 |
| `claims/world.ts` | Load the target plan, competing work, holder evidence and remote for a claim | 4d |
| `crew/ordinary-picks.ts` | Apply outstanding work before limiting lanes and recover proved receipts | 1 |
| `runtime/claude/job-inventory.ts` | Read participating job metadata from Codex without starting Claude | 1 |
| `plan/revision/view.ts` | Read assignments, waiting approvals and incoming references | 2 |
| `plan/revision/preview.ts` | Resolve edit targets and build a checked proposal from authoritative inputs | 2 |
| `plan/revision/transfer.ts` | Preserve task identities and approvals, redirect consumers and keep retirement history | 2 |
| `plan/revision/priority.ts` | Advance eligible prerequisites within a spec's existing board positions | 2 |
| `plan/revision/save.ts` | Recheck the proposal at each attempt and confirm the exact revision on origin | 2 |
| `plan/revision/publication.ts` | Publish file and board changes atomically and recover checkout updates | 2 |
| `commands/crew/readiness.ts`, `commands/crew/proposed-readiness.ts` | Observe capacity and holds and evaluate saved or projected work through ordinary refill | 3 |
| `ready/delivery.ts` | Follow prerequisites, shared files and deployment waits through their release groups | 3 |
| `tests/crew-prediction.ts`, `tests/crew-readiness.test.ts` | Compare the preview with native and simulated launches, including plan notice preservation | 3 |
| `crew/pickup.ts` | Verify the worker, command and current assignment before dispatch | 4a |
| `crew/pickup-scope.ts` | Decide which launch and pickup markers may coexist | 4a |
| `context/worker-startup.ts` | Check the current assignment, checkout, holders, published enrollment and project startup checks | 4c |
| `context/worker-result.ts` | Save a private copy of the assignment and additional effective notes before display | 4c |
| `crew/reservation-transaction.ts` | Protect reservation changes and compare the saved state before writing | 4a |
| `runtime/codex/ordinary-history.ts`, `runtime/codex/worker-shutdown.ts` | Check the original assignment, terminal actions and helper ancestry across unload | 4b, 4g |
| `crew/worker-progress.ts` | Verify checkout, claims and published progress before retirement | 4b |
| `crew/retirement.ts`, `commands/crew/tick-retire.ts` | Reconcile the exact retiring attempt across the run and reservation writes | 4b |
| `commands/crew/tick-refill.ts` | Recheck a saved continuation and refill eligible slots | 4b |
| `crew/wait-project.ts`, `crew/wait-state.ts` | Match the overseer and generation, compare with changes handled by tick | 4e |
| `crew/wait-loop.ts`, `crew/wait-local.ts`, `crew/wait-board.ts` | Schedule serial reads of worker, checkout, board and origin evidence | 4e |
| `crew/completion.ts` | Require published work, resolved ownership and verified PR delivery before finishing | 4e |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `runtime/legacy-writer.ts`, `workspaces/coordination.ts` | Ordinary admission and exclusion across linked checkouts | [Admission](ledger/decision-ordinary-admission.md) |
| `commands/trees.ts`, `trees/place.ts` | Verify an assigned worker's existing checkout before claiming | [Admission](ledger/decision-ordinary-admission.md) |
| `crew/reservations.ts`, `crew/background-admission.ts` | Bind a checkout, save a receipt and retire only the matching attempt | [Admission](ledger/decision-ordinary-admission.md) |
| `commands/context.ts`, `commands/join.ts`, `commands/doctor.ts` | Share current reads and reuse verified enrollment | [Simplification](ledger/principle-simplify-the-worker-path.md) |
| `context/packs.ts`, `context/references.ts`, `context/in-flight.ts`, `plan/phase-notes.ts` | Separate stable references from live tasks, answers and relevant handoffs | [Replay](research/phase-4/2026-12-17-worker-brief-and-recovery.md) |
| `context/code-map.ts`, `context/phase-block.ts`, `lessons/recall.ts` | Retain critical constraints and recover long material without repeated startup | [Simplification](ledger/principle-simplify-the-worker-path.md) |
| `commands/claim.ts`, `commands/claim-push.ts`, `board/joined-activity.ts` | Identify competing work and distinguish claim from branch publication | |
| `plan/read-plans.ts`, `plan/state-source.ts`, `workspaces/views.ts` | Share decoded plans within a single record view and compare changed file plans | [Claim replay](research/phase-4d/2026-12-17-4.5-replay.md) |
| `dispatch.ts`, `commands/push.ts` | Pass the verified worker to shared context and apply normal PR and hook policy to initial publication | [Replay](research/phase-4c/2026-12-17-4.4-replay.md) |
| `commands/crew/wait.ts`, `crew/roster.ts`, `runtime/crew-host.ts` | Shared wait lifecycle and host observations | [Progress](ledger/decision-verified-crew-progress.md) |
| `runtime/codex/ordinary-crew.ts`, `runtime/codex/native-crew.ts`, `runtime/claude/crew.ts` | Verify assignments, read worker state and perform host operations | |
| `runtime/codex/worker-start-native.ts`, `runtime/codex/worker-observe.ts` | Separate first-input verification and same-turn steering from session cleanup | [Progress](ledger/decision-verified-crew-progress.md) |
| `crew/tick-step.ts`, `crew/close-out-run.ts`, `crew/lane-close-out.ts` | Distinguish a failed start, saved progress and verified completion | [Progress](ledger/decision-verified-crew-progress.md) |
| `commands/crew/tick.ts`, `commands/crew/tick-ports.ts`, `crew/close-out.ts` | Reconcile a change, check delivery and refill eligible slots | [Progress](ledger/decision-verified-crew-progress.md) |
| `crew/machine-participants.ts` | Discover handles independently of operational runs | [Admission](ledger/decision-ordinary-admission.md) |
| `crew/managed-run-capacity.ts` | Verify membership under the machine lock before saving a reservation | [Admission](ledger/decision-ordinary-admission.md) |
| `tests/crew-ordinary-git.ts` | Exercise entry, assignment, pickup and actual Git claims | [Admission](ledger/decision-ordinary-admission.md) |
| `commands/plan.ts` | Shared show, preview, checked save and creation entry | [Recovery](ledger/decision-revision-recovery.md) |
| `board/lanes.ts` | Apply the saved preference after normal ranking and before crew picks | |
| `board/load.ts`, `crew/pick.ts`, `commands/ready.ts` | Run the ordinary selection decision on read-only inputs | [Admission](ledger/decision-ordinary-admission.md) |
| `runtime/codex/ordinary-work.ts` | Check native revision scope against the original request | [Recovery](ledger/decision-revision-recovery.md) |

## External references

- [Execution](../../../skills/spec/execute.md), [Stage B](../../../skills/spec/resume.md#b2-batch-outstanding-reads), [crew](../../../skills/spec/oversee-crew.md) and [handoff](../../../skills/spec/handoff.md) must describe the same ordering, limits and recovery decisions as the callers.

- [Shared execution capacity](../codex-runtime-support/ledger/decision-execution-capacity.md)
- [Ordinary crew on Codex](../../../skills/spec/native-entry.md#ordinary-crew)
