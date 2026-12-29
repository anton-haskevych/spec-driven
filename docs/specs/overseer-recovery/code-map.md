# Code map for overseer recovery

Record load-bearing files as the phases land. The [research](research/2026-12-27-wave-1-recovery.md) describes the starting point.

## Planned decision owners

Paths below start in `skills/spec/tools/` unless marked repository root. Replace pointers as implementation lands. The two tables below this map record shipped changes only.

| Question | First places to inspect | Phases |
| --- | --- | --- |
| How does a delayed handoff resume? | `crew/worker-progress.ts`, `commands/crew/continue.ts`, `commands/crew/{advance-release,crew-board,delivery}.ts`, `plan/{delivery-history,lane-delivery}.ts` | 1, 2 |
| Can the reviewed operation still apply? | `commands/plan.ts`, `plan/revision/{preview,save,publication}.ts`, `phases/review-refs.ts`, `plan/plan-diff.ts`, `claims/take-claim.ts`, `record/git-history.ts` | 3 |
| Which facts are confirmed and which are pending? | `sync/{fetch,round}.ts`, `record/{read,ref,confirmed}.ts`, `plan/read-plans.ts` | 4 |
| What enforces the dependency rules? | Repository root `bunfig.toml`, `scripts/{contributor-checks,phase-tests}.ts`, `tests/runtime-boundaries.test.ts` | 5, 11 |
| Is a read capable of starting work? | `commands/crew/{worker-observation,observe-plans,preview-crew,crew-launcher}.ts`, `runtime/write-guard.ts`, `dispatch.ts` | 6 |
| Which prerequisite or approval is missing? | `ready/{refs,ready-set}.ts`, `crew/start-approval.ts`, `commands/crew/{tick-selection,before-start}.ts` | 7 |
| Can this worker still start? | `commands/crew/{start-check,second-look,cloud-steps}.ts`, `commands/take-claim.ts`, `crew/{claim-for-worker,start-evidence,verify-start,required-code,prepare-cloud-branch}.ts` | 7 |
| What does an interrupted folder or launch check mean? | `workspaces/scan.ts`, `hub/change.ts`, `crew/{workspace-overlap,reconcile-launch}.ts`, `crew/rules/cloud-destination.ts` | 8 |
| Which work can proceed and what landed? | `crew/{scope,pick}.ts`, `sync/cloud-tips.ts`, `crew/actions/{tick,carry-cloud,deliver-cloud}.ts`, `publish/merge-back.ts`, `core/remote-push.ts` | 9, 10 |
| What proves each behavior? | Existing caller tests, `tests/fake-record.ts` and `tests/simulator/`. See [enforcement](architecture.md#seven-enforcement-commitments). | All |

## Introduced by this spec

| File | Role | Phase |
| --- | --- | --- |
| `crew/publication.ts` | Attribute pending changes, recognize release waits and compare completion evidence | 1 |
| `commands/crew/continuation-plan.ts` | Check the owner, wait once for selected changes and recheck the published plan | 1 |
| `plan/previous-delivery.ts` | Read the previous cut and identify affected lanes from the published snapshot | 2 |
| `tests/{release-board,resume-board,release-resume}.ts` | Exercise legacy merges, both scheduling passes and local Git handoff | 2 |
| `tests/revision-transport.ts` | Joined review with a peer advance and a changed push destination, called by the record Git test | phase 4 |
| `tests/sync-observation.test.ts` | Partial transfer failures and missing local board history | phase 4 |
| `plan/revision/{decision,authority,record-ops,receipt}.ts` | Decide the reviewed effects, compare the evidence and recover the accepting commit | phase 3 |
| `claims/revision-claim.ts` | Publish recoverable phase markers with the revision | phase 3 |
| `plan/docs/{preferred-groups,new-tasks}.ts` | Validate order and allocate task IDs without importing scheduling or editing | phase 3 |
| `tests/revision-{review,publication,hosts}.test.ts` | Race claims and progress, lose replies and exercise the two host entries | phase 3 |
| `cards/{intent-plan,backlog-origin}.ts` | Separate write planning from decoding and backlog lookup. Confirmation and board rows no longer load creation. | 5 |
| `core/task-count.ts`, `plan/docs/phase-completion.ts`, `pr/lane.ts`, `questions/phase-about.ts` | Supplying counts, lane and question identity no longer loads state, PR or YAML readers into rules | 5 |
| `tests/{module-graph,module-boundaries.test,lint-boundaries.test}.ts` | Detect cycles, indirect workflow calls and configured Bun violations | 5 |
| `crew/{worker-observer,worker-identity}.ts` | Share worker identity and liveness without importing the launch workflow | 6 |
| `plan/revision-scope.ts` | Parse revision options outside the workflow so the write guard and plan command agree | 6 |
| `commands/crew/{worker-observation,crew-launcher}.ts` | Read host liveness and find folders independently. Only tick and launch assemble placement. | 6 |
| `commands/crew/{observe-board,observe-plans,render-preview}.ts` | Observe a board, share the plan with its recommendation and render typed picks | 6 |
| `crew/direction.ts`, `commands/crew/prepare-crews.ts` | Classify both overseer spellings before opening the migration and sender path | 6 |
| `plan/git-ancestry.ts`, `sync/write-ports.ts` | Keep ancestry reads independent of PR publication and compose the sender at writes | 6 |
| `tests/observation.test.ts` | Catch duplicate observations, skipped incoming references, premature review clearance and sender or placement access | 6 |
| `crew/workspace-overlap.ts` | Decide which incomplete reads affect a selection and repeat the decision after placement | 8 |
| `crew/reconcile-launch.ts` | Check the original account, pending claims and origin refs before another admission | 8 |
| `tests/{workspace-scope.test,refill-world,isolated-launch.test}.ts` | Replay concurrent reads and a timeout through pickup, placement, outage and recovery | 8 |
| `commands/crew/{cloud-reader,isolated-turn,worker-turn}.ts`, `crew/rules/delivery-order.ts` | Collect observed tips by clone, isolate blocking work in the existing coordinator and order conflicting checkout operations | 9 |
| `tests/{cloud-batch,cloud-runner,independent-groups,simulator/five-workers,simulator/late-push}.test.ts` | Start five workers through admission, verify branch ancestry and replay lost responses, stops and takeover | 9 |
| `core/operation-outcome.ts` | Share typed outcomes across Git replies and guarded host starts | 10 |
| `publish/snapshot-checkout.ts` | Record and finish the exact checkout merge after document publication | 10 |

## Existing files touched

| File | Why we care | Ledger |
| --- | --- | --- |
| `commands/crew/{continue,advance-release,crew-board}.ts` | Prove the predecessor and successor, then refresh scheduling after possible writes | [Confirmed transition](ledger/principle-confirmed-transition.md) |
| `plan/{delivery-history,merge-proof,lane-delivery,ops/continue-branch}.ts` | Keep late work on its original lane until delivery is verified | [Merged lane heads](ledger/gotcha-merged-lane-head.md) |
| `commands/crew/{delivery,start-check,tick-selection,cloud-steps,tick-crew}.ts` | Hold affected starts through dispatch and surface the previous delivery once | [Confirmed transition](ledger/principle-confirmed-transition.md) |
| `plan/intents.ts` | Keep conflicting same-session ticks available for reconciliation | [Confirmed transition](ledger/principle-confirmed-transition.md) |
| `record/{ref,read}.ts`, `sync/{fetch,round,cloud-tips}.ts` | One advertised commit per observation. Worker timestamps belong to watched branches. | |
| `plan/read-plans.ts`, `commands/crew/cloud-ports.ts`, `crew/actions/{carry-cloud,deliver-cloud}.ts` | Shared progress replaces clone tracking. Delivery requires the published report. | [Confirmed delivery](ledger/gotcha-confirmed-delivery.md) |
| `plan/revision/{preview,save,publication}.ts`, `record/git-history.ts` | Keep the proposal fixed and prove paired writes even after later pushes | [Revision identity](ledger/decision-revision-identity.md) |
| `claims/take-claim.ts`, `plan/release-request.ts` | A claimant can replace a published marker and must recheck the work it selected | [Revision identity](ledger/decision-revision-identity.md) |
| `cards/{confirmed,source-doc,spec-card,read}.ts`, `board/card-rows.ts` | Source documents own SPEC_APP. Coverage sender tests catch a lost or repeated replacement notice. | [Card readers](ledger/gotcha-card-reads.md) |
| Repository root `scripts/phase-tests.ts`, `tests/{phase-tests,host-decisions}.test.ts` | Every verify includes architecture and the simulator. Migration code keeps only six counted legacy host comparisons. | |
| Repository root `scripts/contributor-checks.ts`, `AGENTS.md` and `tests/contributor-hooks.test.ts` | Project hook replays catch an omitted tenth path and preserve lint errors ahead of runtime suggestions | |
| `tests/runtime-boundaries.test.ts`, `bunfig.toml` | No impure rule or private workflow exemptions. Preview checks follow the full import graph. | [Host entries](research/phase-5/2026-12-29-host-entries.md) |
| `mainline/{load,main-documents,committed-files}.ts`, `plan/state-source.ts` | Select peer documents by plan source and defer joined phase prose. Only complete reads update the document cache. | |
| `dispatch.ts`, `runtime/write-guard.ts`, `commands/crew/{open-crews,worker-hosts}.ts` | Help leaves worker services unopened. Plan queries leave old files and queued saves in place. | [Directed reads](ledger/gotcha-directed-reads.md) |
| `tests/{start-evidence.test,assigned-claim.test,dependent-cloud}.ts` | Reopen a producer at placement, claim and branch creation. Check the worker, remote claim and ancestry of the dispatched commit. | [Placement scan](ledger/gotcha-placement-scan.md) |
| `board/{load,folder-look}.ts`, `workspaces/{scan,folders,folder-store}.ts`, `hub/change.ts`, `claims/world.ts` | Scope Git reads, preserve full observations and evict only from a confirmed listing | [Placement scan](ledger/gotcha-placement-scan.md) |
| `crew/actions/{launch,launch-cloud,tick}.ts`, `crew/launch-ports.ts`, `crew/rules/{cloud-destination,worker-life,slots}.ts`, `commands/crew/cloud-steps.ts` | Persist interruption evidence and recheck the original binding through dispatch | [Branch sweep](ledger/gotcha-branch-sweep.md) |
| `tests/{board-folder-look,cloud-refills,simulator/cloud-launch}.test.ts` | Catch stale cache writes, replay after refusal and duplicate issues after a lost reply | [Replay](research/phase-8/2026-12-29-isolation-results.md) |
| `crew/{pick,at-work,wait-board}.ts`, `commands/crew/tick-selection.ts` | Check active and newly reserved destinations, preserve named ownership and wake on changed producer merge identity | [Five-worker proof](ledger/gotcha-concurrent-collection.md) |
| `crew/actions/{tick,carry-cloud,deliver-cloud}.ts`, `commands/crew/{coordinator-main,cloud-ports}.ts` | Settle independent completions during a blocked turn and retain the claim through cleanup | [Cleanup lease](ledger/gotcha-delivery-cleanup.md) |
| `crew/{land-cloud,deliver-lane}.ts`, `plan/lane-delivery.ts`, `publish/{merge-back,push}.ts` | Check exact branch evidence, serialize shared writes and refuse unknown counts or divergent history | [Caller evidence](research/phase-9/2026-12-29-delivery-results.md) |
| `core/{remote-push,land-on-ref}.ts`, `publish/{lane-rejection,save-send,merge-back}.ts` | Classify replies, retry proven races and check fresh ancestry before saving a snapshot | [Caller evidence](research/phase-10/2026-12-29-recovery-results.md) |
| `record/{next-group,unsent}.ts`, `sync/{send,sender}.ts`, `crew/publication.ts` | Preserve the denied batch and claim while independent changes continue | [Denied writes](ledger/gotcha-denied-claims.md) |
| `crew/actions/{start-session,carry-cloud,deliver-cloud}.ts`, `crew/rules/start-fate.ts` | Distinguish an issued launch and recheck who can finish each handoff step | [Recovery replays](research/phase-10/2026-12-29-recovery-results.md) |

## External references

[Project gates](../_playbook/gates.md)
