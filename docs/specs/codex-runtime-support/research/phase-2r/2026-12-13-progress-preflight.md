# 2r personal preflight · 2026-12-13

## Findings that change the plan

1. The selection binding lives in native-step.ts:56–74. native-pickup.ts:125 handles orientation. Keep capture and orientation intact. Validate progress against the exact ready marker from entry-success.ts:123 and the active selection. Keep prior completion checks for a later explicit update.
2. native-update.ts:67 shares held state with phase notes. Confine progress changes to ticks. phase-binding.ts:58 and native-update.ts:117 exclude file variants from the observed caller. Keep genuine policy restrictions, verify both file policies.
3. file-progress.ts:94,121 rejects a second task in the running turn. Distinguish exact steps and prevent a repeated relative selector from ticking a different task. Verify the final bytes. joined-update.ts:104 only takes the old note from pickup. Compare the original plan and task as well.
4. coordination-request.ts:193,220 routes recovery differently from observed phase calls. tick-recovery.ts:178–217 asks even for exact readback. Separate no-send reconciliation from explicit retry. Existing tests/offline-tick-remote.ts:82 injects failure too late for a one-call update.

## Clean Code
| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Separate progress from approval in native-update.ts:31 |
| Functions | Bites | Split tick-recovery.ts:86 by proof responsibility |
| Comments | Inert | |
| Data | Bites | Keep fileProgress at file-progress.ts:69 |
| Errors | Bites | Return stale or uncertain as in joined-update.ts:66 |
| Boundaries | Bites | Use phase-binding.ts:24 |
| Tests | Bites | Count sends in shared-phase-fixture.ts:39 |
| Classes | Inert | |
| Simple design | Bites | Remove consent at joined-update.ts:75 |

## Clean Architecture
| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | Keep native-step.ts:56 at edge |
| Circles | Bites | managed-edit.ts:40 guards file writes |
| Crossing | Bites | Use UpdateRequest at joined-update.ts:53 |
| Humble object | Bites | Keep capture outside progress policy at phase-binding.ts:49 |
| Policy | Bites | Reuse checkEvidence at joined-update.ts:119 |
| Cohesion | Bites | Keep retry inside tick-recovery.ts:178 |
| Coupling | Bites | Avoid importing crew commands into native-update.ts:31 |
| Screaming architecture | Inert | |
| Tests | Bites | Use record-tick.git.test.ts:38 |

## SOLID
| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Separate editor and handoff author at native-update.ts:67 |
| OCP | Bites | Reuse fileProgress for both hosts at paired-progress.ts:55 |
| LSP | Bites | Preserve paired-board-recovery.ts:118 no-send contract |
| ISP | Bites | Use only native observation fields in phase-binding.ts:24 |
| DIP | Bites | Use existing writer port at phase-binding.ts:42 |

## Domain
| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Tick means one task at coordination-request.ts:82 |
| Identity | Bites | Compare qualified actor at joined-update.ts:184 |
| Invariants | Bites | file-progress.ts:56 validates selector |
| Aggregate | Bites | Compare phase and tasks at joined-update.ts:104 |
| Cross aggregate | Bites | Preserve pending receipt in paired-board-recovery.ts:145 |
| Repository | Bites | gitRecordPort at joined-update.ts:103 |
| Factories | Bites | phaseFixture at shared-phase-git.ts:116 |
| Services | Inert | |
| Events | Inert | |
| Context | Bites | Keep release separate at coordination-request.ts:192 |
| Translation | Bites | native-step.ts:56 binds native request |
| Wire | Bites | Retain historical file-progress.ts:88 receipts |
| Specification | Inert | |
| Pure assertions | Bites | Compare exact after state at joined-update.ts:190 |

## Amendments

1. Test current execute then bind active work to the original ready turn. Support later explicit update, retain rejection of stale replies and changed versions.
2. Check per-task file history, joined identity and exact readback. No new authority or activation. Retain independent host evidence.
3. Test lost delivery at the initial send. Reconcile exact results without another turn. Unconfirmed retry stays separate.

## Defaults applied

Use existing receipt formats and Git-only disposable origins. Keep phase notes and release unchanged. The fast Git guard at tests/real-git/tripwire.ts:14 cannot establish host isolation. Inspect runners separately.

## Forks for you

None.
