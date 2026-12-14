# Phase 2h preflight, 2026-12-12

## Findings that change the plan

1. board-decision.ts:87 and paired-board-writer.ts:13 already share the question reader. Importing paired orchestration would cycle and may discover hosts. Use injected verified writer evidence and the record port only. Source paths in this review start at skills/spec/tools.
2. commands/managed-plan-edit.ts:59–113 accepts five edits. New plan apply is a distinct create operation (commands/join.ts:114–133). Reuse draftPlan and reject any existing spec data. Structure remains online only per commands/managed-plan.ts:96.
3. plan/ops/move.ts:19–29 and plan/ops/task.ts:33–41 do not enforce an all-new batch. Check the exact affected tasks and combined dependencies like runtime/codex/phase-structure-source.ts:41–75 before approval.
4. record/outbox.ts:55–82,142–196 can send unrelated work. Restrict to a clear queue on entry and one authenticated field on recovery. Bind raw receipt, published value and choice. Verify the whole chain at record/replay.ts:73–84.
5. tests/real-git/fast-tier.ts:8–21 and tripwire.ts:5–12 detect Git via PATH, not host discovery or excluded fixtures. The register is frozen. Use an isolated proof for the changed record paths and audit imports independently. Mixed suites remain excluded by assignment.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | BoardChangeScope distinguishes a write from BoardDecisionScope answers. |
| Functions | Bites | Split review, plan preparation and send. Keep below 50 lines and at most four parameters. |
| Comments | Bites | Explain only the replay evidence invariant. |
| Data | Bites | Clone plain approval values, omit ports. |
| Errors | Bites | House Result and existing field null clears win over exceptions and null bans. |
| Boundaries | Bites | RecordPort already abstracts Git. |
| Tests | Bites | Start with corrupted attempt history, then approved operations. |
| Classes | Inert | |
| Simple design | Bites | Reuse planWrites and typed factories. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | record/replay imports no host policy. |
| Circles | Bites | Codex adapter composes inner planners and outer port. |
| Crossing | Bites | Scope carries bytes and values. |
| Humble object | Bites | Inject BoardSession and approval. |
| Policy/detail | Bites | fieldPlan owns expected-value comparison. |
| REP | Inert | |
| CCP | Bites | Keep structure checks with structureEdit. |
| CRP | Bites | No dependency on crew. |
| ADP | Bites | No reverse import to paired-board-writer. |
| SDP | Bites | Keep queue code independent of Codex. |
| SAP | Inert | |
| Screaming architecture | Bites | Keep names aligned with board and replay. |
| Tests outside | Bites | Git setup only in tests/fixtures. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Editor approves, record store reconciles. |
| OCP | Bites | Keep questions and future deployment approvals separate. |
| LSP | Bites | Fake and real RecordPort obey leases. |
| ISP | Bites | Scope excludes installation readers. |
| DIP | Bites | Reuse BoardSession.verifyLease and RecordPort. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Distinguish queued, refused and landed. |
| Entity/value | Bites | Keep task IDs across moves. |
| Invariants | Bites | pinnedPlan protects completed work. |
| Aggregate | Bites | One record commit including stamp. |
| Cross aggregate | Bites | Existing atomic record rules win. No file publication. |
| Repository | Bites | One RecordPort. |
| Factories | Bites | Use phaseDoc, joinedDocs, fakeRecord. |
| Services | Bites | Use withStamp for new changes only. |
| Events | Inert | |
| Context/kernel | Bites | Keep shared intents unchanged. |
| Translation | Bites | Strict structureEdit, draftPlan and validFieldRequest. |
| Published language | Bites | Preserve queue and trailer formats. |
| Specification | Inert | |
| Pure functions | Bites | Preview without side effects on RecordView. |

## Amendments

1. Add import-only applyBoardDecision in runtime/codex/board-decision.ts. Receive a prebound, leased BoardSession, RecordPort, writer facts and a required source recheck. Bind generation, checkout, actor, exact tip, version, request and resulting changes in BoardChangeScope. Recheck after copied approval and before effects. No raw dispatch.
2. Prepare in phase-structure.ts from a validated draft or structural argv through newSpecPlan or pinnedPlan. Validate full preview, graph and exact batch. Use fieldPlan for validated field intents with explicit prior. Pin actual bytes at commit and never retarget on refusal.
3. In record/replay.ts harden lineage and keep exact record port guards host-neutral. Use sendIntent with no unrelated runners, flushOutbox only for one matching original-editor field, separate conflict confirmation and conditional removal. No implicit deployment. Tests add stale approval, refusal, lost reply, queue replacement and disposable descendant proof. No cap split needed. The proof needs a recording lease and Git-only runner.

## Defaults applied

The source boundary accepts already verified writer and source evidence. Native binding and plan stub publication stay in the existing installed workflow. Shared ledger candidate for the serialized owner is the distinction between a recognized trailer and a fully verified receipt chain.

## Forks for you

None.
