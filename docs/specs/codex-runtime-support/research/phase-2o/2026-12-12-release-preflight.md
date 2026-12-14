# Personal preflight · 2o · 2026-12-12

## Findings that change the plan

1. runtime/codex/managed-end.ts:36 sends work. Route an explicit private release through coordination-request.ts:165. Reconstruct only an existing approved destination from phase-approval.ts:61 and lane-publication.ts:27. Neither a fresh send nor another gate run is appropriate.
2. commands/managed-handoff.ts:125 and publish/managed-handoff.ts:84 only close ordinary branches. Reuse commands/close-check.ts:42 and close/gather.ts:34 for lanes. A tested merge alone does not finish the phase. tests/lane-seed.ts:25 starts with open tasks.
3. claims/managed.ts:66 skips occupation checks for release. Under workspace coordination verify live coverage, cwd and competitors, writer, plan, claim bytes, all exact refs and empty queue before and after effects. commands/handoff-recovery.ts:39 permits a net deletion across many commits. Prepare one exact session deletion, atomically lease both changed refs and retain the mirror until verified.
4. tests/real-git/tripwire.ts:5 excludes Git files. tests/real-git/repo-builds.ts:11 restricts fixture construction. Extend existing registrations and audit transitive calls. Keep external observations recorded.

## Clean Code

|Rule|Verdict|Consequence|
|---|---|---|
|Names|Bites|Published and released remain distinct in commands/phase-send.ts:12.|
|Functions|Bites|Separate inspection, approval and cleanup around claims/managed.ts:126.|
|Comments|Bites|Explain exact child proof at commands/handoff-recovery.ts:39.|
|Objects and data|Bites|Pass HandoffRecovery values from commands/handoff-recovery.ts:20.|
|Errors|Bites|Return a held Result as in claims/release-recovery.ts:88.|
|Boundaries|Bites|Inject Git and GH at close/gather.ts:34.|
|Tests|Bites|Run the first red through coordination-request.ts:165.|
|Classes|Inert| |
|Simple design|Bites|Keep one closeVerdict at close/verdict.ts:84.|

## Clean Architecture

|Rule|Verdict|Consequence|
|---|---|---|
|Dependency|Bites|Keep native turn parsing outside claims/managed-store.ts:158.|
|Circles|Bites|Adapters supply publication proof to the shared command.|
|Crossing|Bites|Keep reservation data from claims/managed.ts:52.|
|Humble object|Bites|Record selection at phase-binding.ts:52.|
|Policy and detail|Bites|Use existing close/gather.ts:34.|
|Cohesion|Bites|Keep lane approval with lane-publication.ts:75.|
|Coupling|Bites|No Codex imports into close/verdict.ts:62.|
|Discoverability|Bites|Use a dedicated handoff release command beside commands/phase-send.ts.|
|Tests|Bites|Register beside tests/record-tick.git.test.ts:14.|

## SOLID

|Rule|Verdict|Consequence|
|---|---|---|
|SRP|Bites|Host owns reply evidence, claim store owns mutation.|
|OCP|Bites|Keep ordinary release intact at claims/managed-store.ts:158.|
|LSP|Bites|Keep Runner failure behavior in tests/publication-transport.ts:9.|
|ISP|Bites|Never require launch authority to inspect a published handoff.|
|DIP|Bites|Use existing managed claim readers at claims/managed.ts:80.|

## Domain

|Rule|Verdict|Consequence|
|---|---|---|
|Language|Bites|Use release only, consistent with runtime/codex/branch-release.ts:15.|
|Entity and value|Bites|Match the entire reservation in claims/managed.ts:52.|
|Invariants|Bites|Keep queue and ref checks at mutation.|
|Aggregate|Bites|Lease claim and board together when registered.|
|Across aggregates|Bites|Recover the local mirror from claims/release-recovery.ts:119.|
|Repositories|Inert| |
|Factory|Bites|Extend tests/reviewed-lane-fixture.ts:77.|
|Services|Bites|Reuse close/verdict.ts:62.|
|Events|Inert| |
|Contexts|Bites|Worker shutdown and refill belong to 3h.|
|Translation|Bites|Native responses stay at coordination-request.ts:165.|
|Wire|Bites|Reject unbound release before discovery.|
|Specification|Bites|Keep pending docs and PR rules at close/verdict.ts:141.|
|Assertions|Bites|Count sends in tests/publication-transport.ts:9.|

## Amendments

1. Bind release to one explicit phase and one private adapter. Revalidate 2m or 2n approval, turn, actor and attempt without entering publication.
2. Reuse close policy. Save exact cleanup evidence before the leased mutation and support readback after interruption. Any ambiguity holds. Never remove the checkout or alter crew capacity.
3. Test a completed lane, an incomplete lane, joined and file handoffs, stale and lost outcomes and successor protection through the real dispatcher.

## Defaults applied

Keep the physical checkout intact. Release concerns its claim and session registration. Tree pruning and worker refill have separate owners.

## Forks for you

None.
