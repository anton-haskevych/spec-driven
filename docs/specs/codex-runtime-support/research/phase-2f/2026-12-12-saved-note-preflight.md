# Phase 2f preflight · saved note · 2026-12-12

## Findings that change the plan

1. No clear can prove a next save. runtime/codex/shared-handoff-scope.ts:85–101 and ecca87a4 phase-note.ts:78–84 require a predecessor. Refuse before any mutation, including with genuine proof.
2. The historical writer depends on absent exports in runtime/codex/native-update.ts:57 and paired-board-recovery.ts:40–69. Keep a read-only recovery boundary for an already saved note. Use existing pendingProgress for a queued attempt. Read the historical receipt format for a completed save whose queue is gone. Never dispatch a write on failed proof.
3. runtime/managed-edit-checks.ts:27–38 checks the registration, but a session can have a different planVersion. Check the writer stamp against the joined plan alongside the existing stored comparison. record/read.ts:50–52 rejects malformed or newer metadata, unlike raw openRecordView. Apply equivalent protection on recovery.
4. Historical phase-note-receipt.ts:74–109 admits arbitrary task closures. Reconstruct only one attributed, evidenced, non-gate closure per linear step with plan/ops/tick.ts. Preserve all other phase and question data. Unknown history refuses.

House rules from skills/spec/principles.md:25–79 favor pure policy, injected edges, result values over exceptions and typed factories. No nearer rules or persona library. References below start at skills/spec/tools.

## Clean Code against note recovery

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | recoverPhaseNote returns stored evidence, never publication permission |
| Functions | Bites | Separate receipt decoding from verification in phase-note-receipt.ts |
| Comments | Bites | Explain why a clear cannot be followed by a save at shared-handoff-scope.ts:96 |
| Objects and data | Bites | Keep RecordView opaque, record/view.ts:7 |
| Errors | Bites | Match originalJoinedPhase refusal by absence, catch read errors at the edge |
| Boundaries | Bites | Reuse validAttempt and reconcileAttempt in record/replay.ts:46–84 |
| Tests | Bites | Assert unchanged records and two successful reads in phase-note tests |
| Classes | Inert | |
| Simple design | Bites | No new writer or retry command per native-joined-handoff.ts:99–113 |

## Clean Architecture against note recovery

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | plan/joined-handoff-note.ts:7 receives a version value, no Codex imports |
| Four circles | Bites | Handoff data, joined policy, recovery adapter and Git detail remain distinct |
| Crossing boundaries | Bites | Pass existing EntryReceipt and Reservation from native-joined-handoff.ts:87 |
| Humble object | Bites | Keep filesystem checks by readEntry in phase-note-receipt.ts |
| Policy and detail | Bites | Reuse originalJoinedPhase, avoid Git in plan policy |
| REP | Inert | |
| CCP | Bites | Receipt interpretation and verification evolve together |
| CRP | Bites | Recovery should not require installed selection services from paired-board.ts:41 |
| ADP | Bites | No runtime dependency back to native-joined-handoff.ts |
| SDP | Bites | Depend on RecordView and Git values |
| SAP | Inert | |
| Screaming architecture | Bites | Use the assigned phase-note modules |
| Outer tests | Bites | Reuse git-repo.ts:80 only through existing registration |

## SOLID against note recovery

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Phase owner requests recovery, record adapter proves the save, publisher stays separate |
| OCP | Bites | Future clear requires its own receipt and safe successor proof |
| LSP | Inert | |
| ISP | Bites | Use narrow evidence, no launch services from BoardScope |
| DIP | Bites | Supply Git via native caller and recording fixture, record/ref.ts:24 |

## DDD against note recovery

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Stored handoff differs from display text in plan/phase-notes.ts:30–45 |
| Entity and value | Bites | Identify the attempt by nonce and commit, record/replay.ts:8 |
| Invariant ownership | Bites | joinedHandoffNote owns question eligibility |
| Aggregate | Bites | Validate one pinned RecordView and parent |
| Cross aggregate | Bites | No release based on local receipt, entry-success.ts:54 |
| Repository | Bites | gitRecordPort already reads snapshots |
| Factories | Bites | tests/record-factories.ts:11–54 supplies tasks, phases and answers |
| Services and policies | Bites | closeTask owns closure shape |
| Events | Inert | |
| Context and shared kernel | Bites | Keep runtime details out of plan |
| Anti-corruption | Bites | Decode local bytes before trusting attempts |
| Published language | Bites | Preserve the paired-progress payload order, paired-board-recovery.ts:40 |
| Specification | Bites | Use openQuestionOn via joinedHandoffNote |
| Side effects | Bites | No queue removal, push or board mutation by recoverPhaseNote |

## Guard and testing deltas

tests/real-git/tripwire.ts:5 excludes Git suites and cannot detect host discovery. Audit G at 850ef0a7 covers the unchanged fast paths. The exact eleven release paths match integration-delta. New paths must not run writers, installed commands or roster. Verify the fast gate separately from a narrowly named disposable Git case. Keep oversized context-stored-runtime.git.test.ts (362 lines) registration-only without growing it. No helper may import git-repo at runtime. Native joined is 184 lines, plan helper 16. No oversized new function or file. The initial red needs a version supplied to the stored lookup, followed by a real receipt test that distinguishes proof from matching text.

## Amendments applied

1. Gate the registered lookup by plan stamp. Validate compatible record, owner, previous handoff, exact note delta, intent, ancestry and progress in recovery.
2. Return the pinned saved note and commit, with no write permission. Strengthen the existing pending check in native-joined-handoff only. Leave cleared-queue publication and shared writer callbacks to the serialized owners.
3. Exercise the original receipt through trackPush and gitRecordPort with a recording Git-only runner. Verify clear refusal, malformed and changed evidence, stale stamps and answered questions.

## Defaults applied

Use the existing stored handoff and the original proof. Preserve and refuse all clears until the next save is provable. No shared ledger writes under this assignment.

## Forks for you

None.
