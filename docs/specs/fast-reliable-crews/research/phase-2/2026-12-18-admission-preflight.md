# Findings that change the plan

1. A phase set can upgrade or drain unrelated queued changes (plan/write-notice.ts:19–23, record/outbox.ts:55–70). Parsed positionals alone do not bound the write.
2. Direct execute needs independent proof for exceptions. crew/run-state.ts:55–70 drops answered text and pr/checks/rollup.ts:8–25 lacks review IDs.
3. A native thread may exist before the first turn is acknowledged (runtime/codex/native-crew.ts:189–209). The adapter drops partial identity. A slot-six test cannot detect a second send after restart.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish preparation and dispatch intent in launch-session.ts:68 |
| Functions | Bites | Extract fallible placement and brief construction there |
| Comments | Inert | |
| Objects and data | Bites | background-admission.ts:87 owns the stored attempt |
| Errors | Bites | launch-session.ts:89 must preserve uncertainty after send |
| Boundaries | Bites | worker-start-native.ts:126 verifies actual first input |
| Tests | Bites | Pause inside the real set action, tests/crew-pickup.test.ts:54 |
| Classes | Inert | |
| Simple design | Bites | Keep transaction.ts comparisons in crew/reservation-transaction.ts:95 |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | coordination.ts:16 accepts scope without parsing commands |
| Circles | Bites | commands/phase/set.ts:12 owns parsing |
| Data crossing | Bites | pickup-scope.ts:37 uses plain evidence |
| Humble object | Bites | native-crew.ts:189 owns RPC |
| Policy | Bites | tick-refill.ts:76 keeps shared checks |
| Cohesion | Bites | reservations.ts:143 owns state transitions |
| Coupling | Bites | Avoid reverse command imports in coordination.ts:16 |
| Discoverability | Inert | |
| Outer tests | Bites | crew-host.test.ts:29 needs a verified selection fixture |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Separate controller preparation from host send at launch-session.ts:89 |
| OCP | Bites | Reject unknown writer variants at coordination.ts:39 |
| LSP | Inert | |
| ISP | Bites | Carry only selection facts through tick-refill.ts:122 |
| DIP | Bites | Use existing runtime/crew-host.ts:28 port |

## Domain boundaries

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | starting remains unsent at background-admission.ts:95 |
| Identity | Bites | Compare launch key and row in reservations.ts:143 |
| Invariants | Bites | Keep uniqueness in reservations-document.ts:54 |
| Aggregate | Bites | Replace whole document in reservation-transaction.ts:64 |
| Across aggregates | Bites | Repair run from receipt via ordinary-picks.ts:43 |
| Repository | Bites | Keep conditional commit in reservation-transaction.ts:64 |
| Factories | Bites | fastCrewDeps at tests/crew-fake-deps.ts:30 |
| Services | Bites | Keep authority in background-admission.ts:54 |
| Events | Inert | |
| Shared kernel | Bites | Keep shared crew/pick.ts:37 |
| Translation | Bites | Normalize phase before admission in launch-session.ts:55 |
| Wire | Bites | Preserve old starting rows in reservations-document.ts:33 |
| Specification | Inert | |
| Pure decisions | Bites | Check overlap both ways in pickup-scope.ts:21–46 |

## Amendments

1. Derive conservative edit and selection scopes. Verify both orders, including expected-only cancellation and a dependent negative control.
2. Reuse selection for targeted launches with evidence for saved work, answers and review. Recheck changed dependencies before send.
3. Capture process and exact marker evidence on starting attempts, hold on child uncertainty. Test abrupt death and readmission through tick. Preserve partial native evidence and verify the original assignment before recovering a receipt. Reuse existing last-slot and lost-run tests.

## Defaults applied

Keep recovery separate from coordination (233 lines) and native observation (227 lines). Use existing result values for refusals. Do not infer authority from a note, PID or age.

## Forks for you

None.
