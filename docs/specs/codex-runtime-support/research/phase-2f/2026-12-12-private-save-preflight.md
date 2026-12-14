# Phase 2f private save preflight · 2026-12-12

## Findings that change the plan

1. The real writer can accept clear and equal content (commands/managed-progress.ts:77–99). Require an existing original note for replacement, block clear before I/O, route identical content only to receipt recovery. Never resend when that proof fails.
2. No need for historical ambient capture. commands/managed-board.ts:61–87 accepts explicit seams and paired-board-recovery.ts:45–75 owns reserve. Bind one synchronous capture there, before push. Keep held native guards through cycle-readers.ts:187–198 for read and refresh. No installed dependencies in tests.
3. Entry identity, plan and question checks must precede writing. phase-note-receipt.ts:44–51,70–76 and runtime/managed-edit-checks.ts:40–80 supply the checks. Pin the live board in approval as well as the phase blob. Session stamping can erase a stale version.
4. A pending tick has its own receipt. tick-recovery.ts:168–176 already pins exact bytes. Verify a changed pickup note there only against that single tick and its base. Ordinary retry must require an empty outbox (phase-note-receipt.ts:66).
5. The tripwire (tests/real-git/tripwire.ts:5–11) detects Git in fast tests, not host probes. The changed Git helper needs a recording runner rejecting non-Git commands. Keep existing registration unchanged by extending checkSavedNote at tests/phase-note-recovery-git.ts:198. Start red on the existing named case, with real managedBoard and trackedProgress before replacing the call with the private operation.

House rules follow skills/spec/principles.md:15–29,43–79 and technical.md:209–213. Explicit result values take precedence over throwing across boundaries. No closer project rules or persona library. References below start at skills/spec/tools.

## Clean Code against private save

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | runPhaseNote distinguishes saved from recovered |
| Functions | Bites | Separate proposal, dispatch and proof in phase-note.ts |
| Comments | Inert | |
| Objects and data | Bites | Keep RecordView opaque |
| Errors | Bites | Use blocked before save, reconcile after uncertainty as native-update.ts:45–47 |
| Boundaries | Bites | ManagedBoardDeps supplies native facts |
| Tests | Bites | Assert one real save before two fresh reads |
| Classes | Inert | |
| Simple design | Bites | No CLI parser or second note policy |

## Clean Architecture against private save

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | Keep joined-handoff-note.ts free of native imports |
| Four circles | Bites | Note value, joined policy, native approval, record adapter |
| Crossing | Bites | Plain board pin and Attempt |
| Humble object | Bites | held supplies the native binding |
| Policy and detail | Bites | Receipt file belongs to phase-note-receipt.ts |
| REP | Inert | |
| CCP | Bites | One pathFor for both directions |
| CRP | Bites | Do not import installed-selection in save policy |
| ADP | Bites | native-update imports phase-note, no reverse import |
| SDP | Bites | Use managedBoard and RecordPort |
| SAP | Inert | |
| Screaming architecture | Bites | Keep save with recoverPhaseNote |
| Outer tests | Bites | New phase-note helper with type-only TestRepo |

## SOLID against private save

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Native owner approves, board writer commits, receipt adapter proves |
| OCP | Bites | trackedProgress keeps existing callers unchanged |
| LSP | Inert | |
| ISP | Bites | Only pass native facts and capture functions used |
| DIP | Bites | Use existing runner and managed board readers |

## DDD against private save

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Compare stored note without the rendered answer appendix |
| Entity and value | Bites | Identify attempt by nonce and commit |
| Invariant owner | Bites | registeredNote checks version and open questions |
| Aggregate | Bites | Pin board plus phaseVersion |
| Cross aggregate | Bites | Preserve claim and registration |
| Repository | Bites | Reuse gitRecordPort |
| Factories | Bites | claimDeps, successEvidence and questionDoc |
| Service and policy | Bites | managed-progress owns noteChange |
| Events | Inert | |
| Context and shared kernel | Bites | No new public operation |
| Anti-corruption | Bites | Decode attempted handoff from the commit |
| Published language | Bites | Preserve progressIntent order and retained JSON |
| Specification | Bites | Refuse unproven progress as phase-note.ts:17–36 does |
| Side effects | Bites | No save on retry or clear |

## Amendments

1. Add private runPhaseNote in phase-note.ts taking typed PhaseNoteWriter with injected ManagedBoardDeps and captured native authority. Adapt held in native-update.ts. Verify original claim under lease, joined pickup, live refs, checkout and plan. Pin question to binding, operation and board. Require exact question and answer for a write.
2. Give trackedProgress explicit attempt capture. Exclusively retain the actual attempted note before sending. Verify landing and retry via recoverPhaseNote and a fresh board read. Keep the existing queued path. Let later updates use only an original or verified replacement with its exact proof.
3. Red then green in the existing named Git case. Assert exact answer, approved task, receipt before queue retirement, claim, unchanged tips and no repeat send. Check negative authority and clear. Do not touch the oversized registration file. No hidden setup extraction required given managedBoard injection.

## Defaults applied

One replacement from original pickup. Same text means read-only recovery. Keep the previous conservative progress limits. No activation or publication.

## Forks for you

None.
