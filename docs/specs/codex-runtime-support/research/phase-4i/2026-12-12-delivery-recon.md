# Phase 4i · shared findings recon

Two independent read-only Codex explorers traced the caller and test harness on 1f2498e2. No checks during recon.

## Seam

- The private planning-request.ts:114–145 dispatches publication-request.ts:48–56 and planning-review.ts:75–151. The published plan adds a reply beyond author-review.ts:70, reservedSelection in author-review-plan.ts:62 and review-history.ts:73. runtime/planning.ts:97–109 requires ancestry that a separate docs snapshot lacks.
- review-replay.ts:47–80 verifies the reports and answers against review-checkpoint.ts:67–93. pickup.ts:184–202 then retires the reservation. pickup-state.ts:58–61 preserves the original handoff. A fresh delivery reader cannot rely on an active pickup.
- managed-review-result.ts:114–162 checks the paired authority. managed-review-binding.ts:40–57 requires a different author source. managed-review-result-git.ts:22–74 checks exact record, version, refs and quiet state. Preserve that distinction.

## Reuse

Reuse publishedAuthorPlan, native history, the scoped findings child, workspace leases, preparePublication and reviewSnapshotMatches, pushReview and the pending receipt pattern of planning-publication.ts:181–194. Keep board authority separate. Preserve earlier accepted reviews for unchanged paths.

## Testing estimate

Register in tests/planning-prep-cases.ts:140 through pilot-workspace.git.test.ts:81. Use the copied package, Unix socket recording clients and real isolated repositories of review-route-fixture.ts:14–59 and managed-plan-request.ts:59–114. First failure expected when asking for a fresh handoff after the publication reply. Run the registered exports in a guarded Bun driver. Never load the mixed-host registrations. Exercise the full panel and drop the findings acknowledgment, then read in a separate process with a new active root. Count sends and starts and inspect the bare tree. Earlier paired tests keep the attempt in memory at tests/managed-review-local.ts:119–157. Avoid extending oversized tests. runtime/planning.ts is 256 lines and needs a prior split. Keep native history and Git verification outside pure decision matching.
