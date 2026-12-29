# Phase 3 revision recon

## Caller

Paths start at skills/spec/tools. Both hosts use dispatch.ts:128,166 and commands/plan.ts:38-55. The command drains local writes even on preview. plan/revision/preview.ts:47-55,116-157 mixes edit, graph, assignments and reporting. approvals.ts:55 and preview.ts:132 read English from phases/review-refs.ts:15 and view.ts:68. plan/plan-diff.ts:16,87 only compares completion waits.

plan/revision/save.ts:60-113 hashes ordered JSON, compares every document and checks only the latest receipt. record/write.ts:36 returns the accepting tip. core/land-on-ref.ts:59-68 retries a board lease loss. publication.ts:59-104 checks the current branch tip only. Neither push leases a claim. commands/take-claim.ts:74 and crew/claim-for-worker.ts:40 check release after taking.

## Reuse

Reuse transfer.ts:153, changedWaits, plan/ops/change, record/git-history.ts:26, claims/remote.ts:25 and the claim lease in claims/take-claim.ts:44. Preserve one coordinated publication and exact task and approval ownership. Older installations understand ordinary claim payloads. A local attempt alone cannot protect another computer.

## First failure

Extend tests/plan-revision.test.ts:146 with a separate phase 1 completion during a phase 2 addition. Run bun test ./skills/spec/tools/tests/plan-revision.test.ts. Expect confirmation and both effects, currently refused. Extract its fixture before growing the 246-line file. Keep the competing move. tests/fake-record.ts:80 needs commit identity. tests/fake-remote.ts:14 can share a claimant across hubs. The static listing at tests/plan-revision.test.ts:32 cannot expose the final race. Exercise later file pushes with a controlled runner. Separate pure decisions from Git and file reads before expanding preview.
