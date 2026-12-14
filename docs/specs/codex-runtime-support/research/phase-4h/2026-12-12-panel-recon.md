# Phase 4h independent panel recon · December 12

Read-only Codex explorers recon_entry and recon_tests checked the 7e988346 checkout independently. Paths below start at skills/spec/tools. No tests ran during recon.

## Seam

- runtime/codex/planning-request.ts:107–125 reaches planning-review.ts:73–86, author-review-cycle.ts:58–73 and author-review.ts:130–177. From there review-entry.ts:79–133 checks approvedPlan, orientation and a fresh reviewer. Keep 4b identity and 4f private launch intact.
- review-panel.ts:87–131 requests the council first. review-bridge.ts:84–99 refuses incomplete groups. review-delivery.ts:22–38 checks paired events per seat but lacks a cross-seat order check. review-entry.ts:145–209 checks reports within one invocation. review-entry-decisions.ts:57–84 binds reports to actual answers only for nonempty questions.
- review-commit.ts:29–41 writes one file. review-bridge.ts:27–35 checks its path. review-accept.ts:21–25 defaults to broader scope. A post-write failure before pickup.ts:187 leaves a reservation whose base HEAD gates fail at author-review.ts:147 and review-entry.ts:84.

## Reuse and testing estimate

- Reuse the pickup writer, createExclusive, committedReview findings-only scope, canonical prompts, native receipts and decision rows. Keep changes away from lane I spin-off handling and public entry.
- tests/pilot-workspace.git.test.ts:70–71 registers planning-review-cases.ts:16–165. It removes packaged test drivers, launches through real subprocesses and records native boundaries. tests/review-live-cases.ts:129–196 executes packaged assignment commands. tests/author-review-cycle-cases.ts:32–229 already covers partial recovery, dissent and replay. The latter and review-entry.ts approach the file cap. Extract additional fixture checks and keep comparisons pure.
- First red through the registered installedReviewRoute case in an isolated local pair. After the fourth report change earlier council prose under the same turn and expect refusal before specialist tasks. Also interrupt after Git writes and expect the identical request to finish the original commit. Avoid mixed host registrations. Check exact command after auditing fixture transport.
