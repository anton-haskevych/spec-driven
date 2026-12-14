# INT8 preflight · 2026-12-12

## Findings that change the plan

1. The phase names record/write.ts. Its lines 28–53 already protect pushes. The gap is private approval composition at runtime/codex/export-request.ts:78–170. Preserve the incoming command and use the existing request and a distinct recovery question when the live plan is absent. Never authorize from absence.
2. Incoming tests/fixtures/join-round-trip.ts:35–44 invents pins. board-invocation.ts:90–94 spends the proposal. Save an exact approval digest after consumption before removal. Derive a possible original tip from at most two sole-parent edges and reconstruct the scope from the original view. Require that digest, the same writer, origin, generation, version and exact published files. No general history walk or retry.
3. sessions/stamp.ts:30–37 leaves stale registration versions unchecked. Enforce a current registration if present in private export preview and include the version in the proposal. Start red with stale registration at the existing preview boundary or the actual private caller after isolating native effects. A missing export symbol is not a behavioral failure.
4. tests/runtime-boundaries.test.ts:10–22 excludes commands and plan. Inspect imports directly. tests/real-git-allowlist.test.ts:32–75 does not prove effects. Use the unchanged Git tier registration. Keep test setup on typed observation ports and avoid installed readers. Split export-request.ts:78–143 before extending the long preview. No changes to the oversized managed-export.ts or unrelated commands.

House rules in principles.md:21–29 and technical.md:38–67,227 prevail. Preserve Result refusals and fail closed at each cross-system transition even where eventual consistency would permit lag.

## Clean Code

|Rule|Verdict|Consequence|
|---|---|---|
|Names|Bites|Use UnjoinRecovery from commands/managed-join.ts:201|
|Small single-level functions|Bites|Split snapshot question rendering from export-request.ts:112–143|
|Arguments and flags|Bites|Use typed ports for join-maintenance.ts:117|
|Side effects and queries|Bites|Write proof only on approval at export-request.ts:160–165|
|Comments|Inert||
|Objects and data|Bites|Reuse ExportScope from managed-export.ts:38|
|Errors and special cases|Bites|Keep blocked result at export-request.ts:26|
|Boundaries|Bites|Use git.out as at export-request.ts:87|
|TDD and FIRST|Bites|Isolate each tests/join-tidy.git.test.ts:83 fixture|
|Classes|Inert||
|Simple design|Bites|No second command for managed-join.ts:211|

## Clean Architecture

|Rule|Verdict|Consequence|
|---|---|---|
|Dependency rule|Bites|Call inward from export-request.ts:145|
|Four circles|Bites|Session value, recovery command, request adapter, Git port per managed-join.ts:211–226|
|Boundary data|Bites|Pass only UnjoinRecovery at managed-join.ts:201|
|Humble object|Bites|Inject board-invocation.ts:43,103 and paired-board-writer.ts:28|
|Policy vs detail|Bites|Keep transition proof at phase-writer.ts:139–206|
|REP|Inert||
|CCP|Bites|Co-locate proof with export-request.ts:141|
|CRP|Bites|Avoid other maintenance paths in paired-export.ts:170|
|ADP|Bites|No request imports into managed-join.ts:1–30|
|SDP|Bites|Reuse record/view.ts:7|
|SAP|Inert||
|Screaming architecture|Bites|Name unjoin approval beside unjoin-guard.ts:29|
|Outer tests|Bites|Exercise requestSnapshot at export-request.ts:180|

## SOLID

|Rule|Verdict|Consequence|
|---|---|---|
|SRP|Bites|Operator reviews at export-request.ts:145, writer verifies at managed-join.ts:211|
|OCP|Bites|No queued maintenance changes at paired-export.ts:93|
|LSP|Bites|Lose acknowledgement after real push per join-round-trip.ts:18|
|ISP|Bites|Only binding functions needed from board-invocation.ts:43,103|
|DIP|Bites|Use supplied writer at paired-export.ts:179|

## DDD

|Rule|Verdict|Consequence|
|---|---|---|
|Language|Bites|Describe only pending cleanup from managed-export.ts:173|
|Identity|Bites|Match actor and generation per managed-join.ts:215–230|
|Invariant owner|Bites|Keep publishedPlan at unjoin-guard.ts:29|
|Aggregate|Bites|Limit cleanup to stamp per phase-writer.ts:187–201|
|Cross-aggregate consistency|Bites|Keep banner pending per managed-export.ts:175|
|Repository|Bites|Use record/ref.ts:24|
|Factories|Bites|Extend tests/fixtures/join-project.ts:45|
|Services and policies|Bites|Keep approval transport out of record/write.ts:28|
|Events|Inert||
|Context and shared kernel|Bites|Use sessions/session-doc.ts actor via sessions/stamp.ts:30|
|Anti-corruption layer|Inert||
|Published language|Bites|Retain export-request.ts:31–38 grammar|
|Specification|Inert||
|Pure assertions|Bites|Match exact saved proposal per export-request.ts:160|

## Amendments

1. Isolate native binding behind typed JoinPorts on runJoinMaintenance and requestSnapshot, passing writer binding through runPairedExport. Preserve installed defaults. First prove normal import and export with exact replies under isolated Git. Keep the extraction green separately.
2. Red on missing recovery question after lost acknowledgement. Add an approval receipt and recovery candidate in runtime/codex/unjoin-approval.ts. Bind a distinct confirmation to current writer and immutable evidence, use recoverUnjoin with existing guard and refresh. Check registration version and actor, stale replies, altered targets and metadata protection. Assert exact pushes and final authority through requestSnapshot. No new public command.

## Defaults applied

Recovery requires a matching private approval receipt. Older unproved handoffs stay held. Scope excludes shared ledger changes.

## Forks for you

None.
