# INT10 preflight · 3f · December 12

## Findings that change the plan

1. A byte-exact merge needs further proof. crew/reservations.ts:182–187 awaits authority after final native evidence. Stage the incoming parent exactly once, then reproduce late activity during this refresh. A second positive read alone cannot prove freshness across it.
2. runtime/codex/worker-trial.ts:108–113 retains an archive reply while worker-dispatch.ts:175–191 accepts a new state version. Prove an unchanged pending intent can recover, but a rewritten state cannot borrow that receipt. worker-reconnect.ts:106–107 checks only the pending fields.
3. tests/owned-worker-control.test.ts:226–245 changes the second terminal scan. Preserve this coverage and isolate a later refresh. tests/real-git/tripwire.ts:3–18 sees Git only. Avoid installed labs and real child control. No new dependencies or protocols.

## Clean Code
| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish release from interrupt in sampleReservedWorker. |
| Functions | Bites | Keep final confirmation within the existing reservation sample. |
| Comments | Bites | Explain the asynchronous refresh gap only. |
| Objects | Bites | Keep WorkerProcessReceipt private. |
| Errors | Bites | Use CHANGED on lost authority. |
| Boundaries | Bites | Validate archive reply in controlWorkerTurn. |
| Tests | Bites | Pair a clean release with a late hold through follow. |
| Classes | Inert | |
| Simple design | Bites | Reuse observeWorker. |

## Clean Architecture
| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | ReservationContext cannot import Codex. |
| Circles | Bites | Reconcile policy consumes observations. |
| Crossing | Bites | Use a synchronous authority predicate if needed. |
| Humble object | Bites | Inject WorkerWorld and recording transport. |
| Policy vs detail | Bites | Keep wire details in worker-reconnect. |
| REP, CCP, CRP | Bites | Separate test data from archive cases. |
| ADP, SDP, SAP | Bites | No reverse runtime dependency. |
| Screaming architecture | Inert | |
| Outer tests | Bites | Use private workerPassFixture. |

## SOLID
| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Lease owner persists, host proves current identity. |
| OCP | Bites | Another runtime supplies observations. |
| LSP | Bites | Preserve unscoped observers. |
| ISP | Bites | Avoid new required client methods. |
| DIP | Bites | Use existing control fence and observer. |

## DDD
| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Stopping never means released. |
| Entity/value | Bites | WorkerHandle plus intent identify control. |
| Invariant | Bites | reconcileWorker decides release. |
| Aggregate | Bites | One leased reservation mutation. |
| Cross-aggregate | Bites | Independent host evidence remains bounded. |
| Repository | Bites | Keep reservation writes in transaction. |
| Factories | Bites | Reuse confirmed and processFixture. |
| Services | Bites | Keep closeOutVerdict. |
| Events | Inert | |
| Context/kernel | Bites | WorkerObservation stays portable. |
| Translation | Bites | Keep control receipts host-local. |
| Published language | Inert | |
| Specification | Inert | |
| Assertions | Bites | Compare completion and verdict before removal. |

## Amendments

1. Keep both reads and authority refreshes. If red, finish scoped release with fresh native evidence after the last asynchronous refresh and synchronous proof and lease checks. Preserve changed-completion refusal. No unbounded polling.
2. Test recovery with changed state or replaced evidence and malformed acknowledgement. If red, constrain retained acknowledgement to the original pending state and identity. No reissue or new control channel.
3. Split scoped archive tests from the 245-line control suite without touching shared registrations. Avoid growth in worker-observe (249) and minimize changes in worker-reconnect (242). No I/O extraction required.

## Defaults applied

Use recording clients and finite recorded process identities only. Keep ambiguous outcomes held. Existing ledger principle-unknown-never-means-free applies.

## Forks for you

None.
