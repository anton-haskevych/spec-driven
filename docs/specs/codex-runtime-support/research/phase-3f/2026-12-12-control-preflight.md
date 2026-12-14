# Phase 3f · Control preflight · 2026-12-12

## Findings that change the plan

1. The three named files alone cannot enforce dispatch identity. runtime/codex/worker-restart.ts:53–80 binds the original file instance. crew/worker-control.ts:73–81 intentionally changes that instance. Pin the INT7 receipt while owned, then check the precise pending row under lease. Reuse the same receipt computation.
2. worker-reconnect.ts:96–120 awaits the last observation after authority refresh. Expose the synchronous lease and saved-text check from crew/reservations.ts:76–82 through the control port. Check after the last await before each effect.
3. worker-observe.ts:212–225 skips settled evidence in assignment mode. Validate original input on running and settled reads while retaining child and handoff checks. Confirm terminal identity from independent process and native observations. Never treat interrupt or terminate success as proof of exit.

## Clean Code against control

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | WorkerTrial distinguishes interrupt, terminate, archive. |
| Functions | Bites | Extract control from worker-reconnect.ts:86 before adding effects. |
| Comments | Bites | Explain the intentional file replacement at worker-restart.ts:75. |
| Objects and data | Bites | Keep WorkerProcessReceipt private lineage private. |
| Errors | Bites | Use Result and pending per worker-trial.ts:89 over thrown cross-layer exceptions. |
| Boundaries | Bites | Decode exact replies by worker-reconnect.ts:112. |
| Tests | Bites | Assert effects and storage per crew-worker-control.test.ts:67. |
| Classes | Bites | Only WorkerProcessReceipt knows live identity. |
| Simple design | Bites | Reuse qualifiedSend at worker-reconnect.ts:152. |

## Clean Architecture against control

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction | Bites | WorkerControlPort must remain host independent. |
| Circles | Bites | Reconciliation inside, reservation orchestration then Codex and injected effects outside. |
| Crossing | Bites | No terminal payload in WorkerObservation. |
| Humble object | Bites | Keep worker-trial.ts:48 connection injected. |
| Policy and detail | Bites | crew/worker-reconcile.ts:60 owns release. |
| REP, CCP, CRP | Bites | Move only shared receipt computation out of worker-restart.ts:53. |
| ADP, SDP, SAP | Bites | Avoid restart → lifecycle → restart cycle. Use type imports. |
| Tests outside | Bites | Dedicated owned-worker-control.test.ts uses recording ports. |

## SOLID against control

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Crew owns intent, host owns native requests. |
| OCP | Bites | Another host implements WorkerControlPort. |
| LSP | Bites | Existing control recordings can ignore the verifier. |
| ISP | Bites | Optional exact terminal port on WorkerTrialConnection. |
| DIP | Bites | No system runner defaults in new cleanup logic. |

## DDD against control

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Keep stopping distinct from closed in worker-reconcile.ts:60. |
| Entity and value | Bites | sameWorker compares full handle. |
| Invariant owner | Bites | Reservation lease owns pending intent. |
| Aggregate | Bites | One reservation transaction per sample. |
| Cross-aggregate | Bites | Separate RPC and independent readback as in worker-control.ts:64. |
| Repository | Bites | reservations.ts owns mutations. |
| Factory | Bites | Reuse workerPassFixture. |
| Services and policy | Bites | Preserve closeOutVerdict. |
| Events | Inert | |
| Context and kernel | Bites | Share WorkerHandle, isolate terminal identifiers. |
| Translation | Bites | WorkerProcessReceipt binds native IDs, never as OS PIDs. |
| Wire language | Bites | Require exact terminated response per observed.json:118. |
| Specification | Inert | |
| Pure assertions | Bites | Compare command identity before any termination. |

## Amendments

1. Scoped control needs the recorded start plus qualified outbound input and unchanged selection, matching root, sole newest turn and pending handle. Preserve prior trial paths and disallow resume for scoped control. Extend the existing follow-up through worker-trial, lifecycle and reconnect. Pin before intent and verify through readback.
2. Under one persisted interrupt intent, allow one optional exact yielded termination after confirmed interrupt and freshly observed interrupted turn, exact action, matching sole terminal and live lineage. Recheck ownership immediately. Verify response and subsequent disappearance independently. Hold on ambiguity, no retries. Archive remains a separate completed-handoff operation.
3. Keep recon red test. Add mid-read reservation drift, later input, wrong terminal, failed control, surviving jobs and archive readback tests. Fast tripwire (tests/real-git/tripwire.ts:3–18) covers Git only. Audit host paths independently. No oversized files need extension beyond replacements. Existing recording ports avoid an I/O refactor.

## Defaults applied

An interrupted worker stays reserved even after confirmed process exit. Only verified completed handoff can release it.

## Forks for you

None. Existing ledger gotcha-native-interrupt-needs-terminal-cleanup covers the durable lesson.
