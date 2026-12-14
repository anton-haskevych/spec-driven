# Phase 2n personal preflight · 2026-12-12

## Findings that change the plan

1. The phase starting files omit coordination-request.ts:146 and tests/publish-merge-back.git.test.ts:170. Add a bound private request only. Reject missing isolated dependencies before board-host.ts:31 can discover a daemon.
2. Historical lane-publication.ts:19 accepts names alone. Resolve the exact gate tasks from the pinned playbook and a trusted allowlist, run them through the injected runner on this head and compare actual outcomes. No shell evaluation, JSON proofs or unbound publication.
3. Historical managed-lane.ts:211–239 recomputes the destination and may resend after ambiguity. Persist the exact intended refs under the lease before the atomic push. Reconcile by readback only, including for main docs. Bind both approvals to the author and original tips.
4. Historical installed-lane-case.ts:75–85 bypasses the application route and tests/installed-file-proof-catalogs.ts:140–150 reaches a prohibited child. Use a recording fixture. The Git tripwire at tests/real-git/tripwire.ts:5 excludes these cases. Audit the call graph separately.

## Clean Code

|Rule|Verdict|Consequence|
|---|---|---|
|Names|Bites|LaneReview names the proposal, PreparedLane the commit.|
|Functions|Fix here|Split historical installed-lane-case.ts:25 by operation.|
|Comments|Bites|Explain two-parent timestamps at managed-lane.ts:115.|
|Data hiding|Bites|Keep LaneTips plain.|
|Errors|Bites|Use Result per managed-lane.ts:54.|
|Boundaries|Bites|BoardReaders at board-host.ts:18 replaces native effects.|
|Tests|Bites|Count sends with publication-transport.ts:6.|
|Classes|Inert| |
|Simple design|Bites|Keep one pushLaneTips at managed-lane-git.ts:98.|

## Clean Architecture

|Rule|Verdict|Consequence|
|---|---|---|
|Dependency rule|Bites|publish owns verification, runtime/codex translates selection.|
|Circles|Bites|coordination-request.ts:146 composes the adapter.|
|Crossing|Bites|LaneRequest carries plain values.|
|Humble object|Bites|Keep active-capture.ts:409 at the edge.|
|Policy/detail|Bites|Use Runner in managed-lane.ts:20.|
|Cohesion|Bites|Separate gate proof from lane Git commands.|
|Coupling|Bites|No board-host import in publish.|
|Discoverability|Bites|Group with managed-lane-scope.ts.|
|Tests|Bites|Exercise coordination-request.ts:146 from registered Git tests.|

## SOLID

|Rule|Verdict|Consequence|
|---|---|---|
|SRP|Bites|Git owns tips, native caller owns turn evidence.|
|OCP|Bites|Extend gate mappings without changing lane approval.|
|LSP|Bites|Runner returns actual exit code per core/run.ts:1.|
|ISP|Bites|Keep recorded gate commands out of normal BoardReaders.|
|DIP|Bites|Inject BoardReaders at coordination-request.ts:146.|

## DDD

|Rule|Verdict|Consequence|
|---|---|---|
|Language|Bites|Keep prepare and publish as separate lane questions.|
|Values|Bites|Compare exact LaneTips.|
|Invariants|Bites|managed-lane-scope.ts:82 checks clean lane.|
|Aggregate|Bites|Verify claim and board with laneTips at managed-lane-git.ts:21.|
|Cross aggregate|Bites|Verify uncertain effects through readback.|
|Repository|Inert| |
|Factory|Bites|Reuse tests/board-command-fixture.ts:63.|
|Service|Bites|Use withLane at managed-lane.ts:54.|
|Events|Inert| |
|Contexts|Bites|Keep existing legacy merge-back untouched.|
|Translation|Bites|Use bindBoardInvocation at board-invocation.ts:37.|
|Published language|Bites|Exact laneRequest parsing only.|
|Specification|Bites|Compare gate tasks with playbook/gates.ts:8.|
|Pure assertions|Bites|Test gate result validation without Git.|

## Amendments

1. Recover the parent via the verified bundle. Preserve original layers separately. Split the fixture before adding cases.
2. Require an explicit isolated board binding with fixed disposable destination. Verify the exact session, actor, floor, branch and claim. Bind original review to the actual prepared commit and test the resulting tree. Keep publication disabled without trusted checks.
3. Reserve an immutable attempt before sending. Compare the actual proposed docs destination during later readback. Preserve uncertainty and the claim. Test fresh calls through the dispatcher.

## Defaults applied

An uncertain or rejected attempt allows readback only. A new send requires separately established authority. No release here.

## Forks for you

None.
