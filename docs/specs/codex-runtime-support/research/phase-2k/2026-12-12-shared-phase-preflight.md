# Findings that change the plan

1. managed-entry.ts:128 and installed-cycle.ts:282 persist two records. Deleting one breaks confirmation and existing compatibility. Put a stateless private orientation before durable entry and keep the installed protocol pending.
2. managed-pickup-plan.ts:52–64 treats absent coverage as sufficient. The Red must replace the peer row, then prove denial for both missing and unavailable coverage. Test a locked checkout separately.
3. native-update.ts:156–232 mixes host calls and approval with the shared tick. Use the existing paired dispatch behind a typed port. Require explicit original-turn evidence, independent reply and current actor before sending. Keep note checks.
4. tests/real-git/tripwire.ts:4–12 sees Git only. Rechecked 850ef0a7 preload, writer readiness parent traces, deferred installation and explicit capacity roster. No runtime delta since INT6. Test the actual mutation with a file-only fixture and recording doubles. Keep shared registration with its owner.

## Clean Code against private pickup and update

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Keep PickupConfirmation and EntryOperation names. |
| Functions | Bites | Separate proposal and landed verification in joined update. |
| Comments | Inert | |
| Objects and data | Bites | Pass narrow writer facts to the adapter. |
| Errors | Bites | Preserve blocked versus reconcile after attempted sends. House Result wins over exceptions. |
| Boundaries | Bites | No daemon in pickup tests. |
| Tests | Bites | Red on existing pickupPlan, then real fixture. |
| Classes | Inert | |
| Simple design | Bites | Reuse managedStatus and resolveManagedTarget. |

## Clean Architecture against entry

| Rule | Verdict | Consequence |
|---|---|---|
| Direction | Bites | Codex depends on commands. |
| Circles | Bites | Adapter supplies observations, board owns writes. |
| Data | Bites | Preserve qualified refs and holder. |
| Humble object | Bites | Supply capture evidence through a narrow port. |
| Policy | Bites | Keep readySet and managedBoard. |
| Cohesion | Bites | Group joined update checks by effect. |
| Coupling | Bites | Use type imports for native contracts. |
| Naming | Bites | Name private helpers after pickup and update. |
| Tests | Bites | Keep fixtures in tests. |

## SOLID against turn binding

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Host verifies turns, existing writer applies ticks. |
| OCP | Bites | No new host branch in shared selection. |
| LSP | Bites | Doubles preserve actor and failure shapes. |
| ISP | Bites | No general runtime provider. |
| DIP | Bites | Inject read, current and send effects. |

## DDD against ownership

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Orientation gives no claim. |
| Entity and value | Bites | Snapshot the target and actor. |
| Invariants | Bites | Reuse pickupPlan and heldPhaseNote. |
| Aggregate | Bites | Preserve the original registration. |
| Cross-aggregate | Bites | Keep partial claim failures recoverable. |
| Repository | Inert | |
| Factories | Bites | Use joinedDocs and runtimeSession. |
| Services | Bites | Use existing claim and board operations. |
| Events | Inert | |
| Context and kernel | Bites | Keep public capabilities unchanged. |
| Translation | Bites | Keep native messages at the edge. |
| Wire | Inert | |
| Specification | Bites | Owner checks stay in readyPlan. |
| Queries | Bites | Read Stage A without durable entry or plan memory. |

## Amendments

1. Tighten paired coverage and placement at pickup. Carry initialWriterProject through inferred capture and refresh. Keep upstream inventory sourcing outside this private operation.
2. Add a private phase-pickup adapter over injected paired readers. Bind explicit or inferred request to the canonical Git checkout, actual published target, original turn and actor. Use managedStatus and existing pickup inspection. Persist the resume intent only after exact separate confirmation, then use enterManaged. Execute retains independent authority. Do not change the installed marker format.
3. Expose the existing joined update behind typed evidence and a send callback. Preserve runPairedBoard in native use. Recheck approval and the 2f note, then verify the landed actor. Prove with isolated Git and unchanged public capability tests. No new Git test registration.
4. No file already over 249 lines needs extension. Native update can shrink. Keep new functions below 50 lines and at most four parameters.

## Defaults applied

Private source binding only. Defer installed transport and shared registration to their owners.

## Forks for you

None.
