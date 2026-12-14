# Findings that change the plan

1. The named files miss phase-dispatch.ts:14. Preserve 2l conflict resolution. Bind a private publication step and separate note decision through the existing coordination caller. Use the approved turn and completed ready entry as at native-update.ts:31–64.
2. currentScope at shared-handoff-scope.ts:214 checks pre-send state. Check confirmed destinations independently after send. publish/managed-handoff.ts:203 omits branch-only unknowns from its loss flag. Treat every ambiguous result as observation only. A known rejection requires complete refusal rows and exact original tips.
3. commands/managed-handoff.ts:209 would release. Use existing preparePublication and sendPublication with shared evidence under a workspace lease. Never enter close. Recheck pending note evidence and hold unverifiable work.

## Clean Code
| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish published from closed in managed-request.ts:15 |
| Functions | Bites | Separate observation and send at publish/managed-handoff.ts:175 |
| Comments | Inert | |
| Objects | Bites | FileHistory at shared-handoff-scope.ts:35 |
| Errors | Bites | Reconcile on missing evidence at phase-dispatch.ts:8 |
| Boundaries | Bites | Record Git via shared-phase-fixture.ts:39 |
| Tests | Bites | Keep Red and verify both lost and rejected pushes at record-tick.git.test.ts:13 |
| Classes | Inert | |
| Simple design | Bites | Reuse phase-note.ts:167 |

## Clean Architecture
| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | Keep turn matching out of publish/managed-handoff.ts:175 |
| Circles | Bites | PhaseBinding at phase-binding.ts:23 supplies observations |
| Boundary data | Bites | Use HandoffRequest at publish/managed-handoff.ts:24 |
| Humble object | Bites | Runner at shared-phase-fixture.ts:39 |
| Policy | Bites | Preserve fileCommits at shared-handoff-scope.ts:104 |
| REP CCP CRP | Bites | Keep rejection digest beside pre-send-recovery.ts:60 |
| ADP SDP SAP | Bites | No reverse import from publish to phase-dispatch.ts:14 |
| Screaming architecture | Inert | |
| Outer tests | Bites | Register in record-tick.git.test.ts:13 |

## SOLID
| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Publisher and closer have separate decisions at commands/managed-handoff.ts:209 |
| OCP | Bites | Both docs policies share sendPublication at :175 |
| LSP | Inert | |
| ISP | Bites | Narrow priorApproval from active-capture.ts:49 |
| DIP | Bites | Inject readers at cycle-readers.ts:165 |

## Domain
| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Keep publication distinct from release in managed-invocation.ts:46 |
| Values | Bites | Preserve receiptKey at entry-success.ts:92 |
| Invariants | Bites | recoverPhaseNote at phase-note.ts:69 |
| Aggregate | Bites | Approved tips at publish/managed-handoff.ts:33 |
| Cross-aggregate | Bites | Verify actual board and feature separately at managed-edit-checks.ts:41 |
| Repository | Bites | Reuse publicationIntent at handoff-intent.ts:125 |
| Factories | Bites | Extend shared-phase-fixture.ts:152 |
| Services | Bites | Keep shared Git policy in publish/managed-handoff.ts:175 |
| Events | Inert | |
| Context | Bites | Original actor at phase-note-receipt.ts:107 |
| Translation | Bites | managed-request.ts:78 renders questions |
| Wire | Bites | Strict porcelain at publish/managed-handoff.ts:200 |
| Specification | Inert | |
| Purity | Bites | Derive retry eligibility from recorded facts at pre-send-recovery.ts:60 |

## Amendments

1. Register the first note question test, then prove separate consent, rejected sends, missing replies, original approval history, moved refs and fresh clone readback. Check answer blobs and negative questions. The fast tripwire excludes Git cases at tests/real-git/tripwire.ts:5. Run them separately. Use existing fixtures, no new external dependencies.
2. Reuse entry and currentScope checks, 2f note and existing leased Git policy. Persist immutable approval and intent before sending. Allow a single new approval only on proven rejection. Require exact tips and real note readback on success. Never release. Keep existing 376-line close command unchanged. New modules under 250 lines, functions under 50.

## Defaults applied

Separate note, publication and release decisions. Uncertain sends allow readback only.

## Forks for you

None.
