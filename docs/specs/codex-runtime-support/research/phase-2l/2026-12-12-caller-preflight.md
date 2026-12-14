# Phase 2l caller preflight · 2026-12-12

## Findings that change the plan

1. The previous helper proof never reached either application caller. runtime/codex/phase-dispatch.ts:9–30 rejects handoff and tests/sync-conflict.ts:90–105 creates its own marker. Use real request dispatch and verify persistence from execution.
2. The docs policy and plan storage differ. runtime/codex/phase-pickup.ts:85–105 rejects files before ready and reports registration as mandatory. Follow managed-entry.ts:60–82 and keep branch registration skipped.
3. Conflicts can prevent pickup. commands/observe-spec.ts:29–56 can report recovery via explicitly named local status without entering a writer. publish/managed-sync.ts:96–108 lists all paths. Limit and label the display. Never import a commit message into a user prompt.
4. tests/shared-phase-fixture.ts:60–80 changes another spec and cannot pass scopedHistory at publish/managed-sync.ts:53–61. Put the lesson in the initial fixture plan. Keep the actual refusal.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish local resolution from publication in managed-request.ts:74 |
| Functions | Bites | Keep dispatch thin at phase-dispatch.ts:9 |
| Comments | Inert | |
| Objects and data | Bites | Preserve PhaseBinding and EntryOperation at phase-binding.ts:23 and sync-entry.ts:193 |
| Errors | Bites | House Result before exceptions, managed-invocation.ts:45 |
| Boundaries | Bites | Reuse cycleReaders at native-update.ts:45 |
| Tests | Bites | Assert caller output through record-tick.git.test.ts:12 |
| Classes | Inert | |
| Simple design | Bites | Reuse originalProof at sync-entry.ts:174 |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | Native caller imports shared resolution, sync-entry.ts:193 |
| Circles | Bites | Git at publish/managed-sync.ts:135, command policy in commands/managed-sync.ts:224, port in phase-dispatch.ts:9 |
| Boundary data | Bites | Narrow typed outcome at managed-invocation.ts:36 |
| Humble object | Bites | Only capture evidence in phase-binding.ts:47 |
| Policy/detail | Bites | Keep approval and retention checks in commands/managed-sync.ts:224 |
| REP, CCP, CRP | Bites | Separate local observation at observe-spec.ts:29 |
| ADP, SDP, SAP | Bites | runtime-boundaries.test.ts:11–20 forbids native imports into shared policy |
| Screaming architecture | Bites | Keep handoff and pickup distinct, phase-dispatch.ts:9 |
| Outer tests | Bites | tests/codex-fixture.ts:8 supplies observation only |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Requester approves, fresh observer reads. observe.ts:34 |
| OCP | Bites | Reuse docs policies from managed-entry.ts:60 |
| LSP | Inert | |
| ISP | Bites | No writer in observe-spec.ts:29 |
| DIP | Bites | Require supplied readers in phase-binding.ts:34 |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Local means no send, native-handoff.ts:31 |
| Entity/value | Bites | Receipt and turn are distinct, entry-success.ts:123 |
| Invariant owner | Bites | withManagedEdit owns lease, runtime/managed-edit.ts:39 |
| Aggregate | Bites | One private ref, commands/managed-sync.ts:241 |
| Cross-aggregate | Bites | No publication or release in sync-entry.ts:193 |
| Repository | Inert | |
| Factories | Bites | Extend shared-phase-fixture.ts:138 |
| Domain service | Bites | Reuse inspectConflict at publish/managed-sync.ts:135 |
| Events | Inert | |
| Context/kernel | Bites | No new command, coordination-request.ts:146 |
| Translation | Bites | Normalize reply at managed-request.ts:74 |
| Published language | Bites | Never accept supplied authority, managed-request.test.ts:29 |
| Specification | Inert | |
| Pure assertions | Bites | Scope visible paths, commands/resolve-docs.ts:61 |

## Amendments

1. Extend the private phase dispatcher for canonical handoff and adjacent reply. Derive the path and both tips from current Git and verified entry, require source-qualified selection, use nativeEntry and cycleReaders. The ordinary question proposes the local version and shows incoming text. Permit reviewed replacement text as a bounded private draft only. Never use a handoff note as the draft. No dispatch to publication.
2. Enable actual receipt creation for existing file plans and both docs policies, still requiring canonical selection, matching plan, current writer, registration or verified skip. Do not widen update, fresh phase or native default routes.
3. Named local status reads the cached branch, pending paths and private resolution. Show uncertainty if evidence is missing. Keep published status unchanged. Test a second session, missing or changed ready evidence, stale turns and edits, loss or refusal, separate publication answer and zero sends. Keep the prior driver regressions. Guard and fixture constraints from recon apply.

## Defaults applied

Use explicit local phase status as the independent recovery reader. Preserve the prior one-document scope and leave registration and publication policy shared. No new approval via arguments.

## Forks for you

None.
