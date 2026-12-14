# Personal preflight · rank 17 · 3f S

## Findings that change the plan

1. The phase file misses joined-selection.ts:123–151 and joined-follow.ts:81–117. Without the writer generation the controller cannot recheck publication after a restart. Use that generation independently of simulation.
2. worker-processes.ts:187–212 requires a live tree. Command completion alone cannot grant clearance. Observe ordinary activity separately and report the specific unknown.
3. worker-cleanup.ts:180 and worker-trial.ts:82 discard the control fence. Preserve synchronous reservation, dispatch and publication checks to the socket write. The existing refill test at crew-joined-refill-git.ts:107 cannot see a missing RPC.
4. worker-observe.ts:249 and worker-reconnect.ts:249 are at the practical file cap. Keep archived observation separate, with unchanged history, absence of descendants, fresh process checks and no resume. Reuse the normal observer while loaded.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, comments | Bites | Name the missing OS evidence in followJoined. Keep protocol details in small adapter functions. |
| Objects, data, classes | Bites | Keep WorkerProcessReceipt private. |
| Errors, boundaries | Bites | Propagate unavailable pages as unknown through WorkerReads. |
| TDD, simple design | Fix here | Record the socket ack and assert readbacks from the registered command. |

## Clean architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency, layers, crossings | Bites | Codex maps host rows to WorkerObservation. Keep reconciliation pure. |
| Humble object, policy | Bites | workerConnection owns raw RPC. |
| Cohesion, coupling, tests | Bites | Keep archive binding beside joined-follow and inject only recorded boundaries in tests. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Scheduler chooses, worker observation reads, reservation policy releases. |
| OCP, LSP | Bites | Preserve the finite receipt contract, no fabricated successes. |
| ISP, DIP | Bites | Forward ControlFence via WorkerControlPort. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language, values, invariants | Bites | A PTY handle and an OS PID have different meanings. Preserve WorkerHandle identity. |
| Aggregates, repositories | Bites | Retain archive-pending and unknown in the existing reservation transaction. |
| Factories, events | Inert | |
| Services, context, translation | Bites | Keep native wire shapes in runtime/codex. |
| Specification, assertions | Bites | Test actual slot retention across restart and lost acknowledgment. |

## Amendments and default

Use the registered joined Git harness for the first behavior. Keep ordinary shutdown held without verified descendant coverage. Use existing bounded process proof to exercise acknowledged close on a separate supported recording. No new store or permissions. No user fork.
