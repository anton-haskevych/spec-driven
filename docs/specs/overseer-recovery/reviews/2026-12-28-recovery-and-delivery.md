---
date: 2026-12-28
spec-phase-at-review: "1 Recover a delayed handoff"
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: recovery-and-delivery
---

# Review of recovery and delivery

*Source of record. Do not edit. The review applies actionable findings to the spec and ledger.*

## Summary

**Fix then proceed.** Keep card c37 as one spec with both original recovery outcomes, D1–D12 and all seven enforcement commitments. Require evidence of the actual transition before using its result. Verify progress through admission and delivery together.

The simplicity, flight software, end user and developer experience (DX) council reviewed 32873c03a and board v2 first. All five specialists listed above reviewed the corrected working copy and v3. Three delegate slots were available at once. All nine reported. No missing roles, parent or prerequisite spec, matching tag playbook or lesson due for graduation. The project gates apply.

I checked all 11 phases and 38 open tasks. Each delivers tested code or its associated guides and checks. No mixed phase, completed task, approval, assignment or pending question needs moving. The review grants no execution or release authority. Paths below start in `skills/spec/tools/` unless marked otherwise. Verified means confirmed in source or a named exercise. Production incidents and future implementation results are outside this verdict.

## Forks put to the user

None. No change of product direction, cross-spec transfer or unresolved disagreement. The earlier one-spec decision stands.

## Resolved by the synthesizer

1. Keep B and C independently buildable. B owns revision identity and publication, C the project observation and object transport.
2. Keep D’s general enforcement out of E’s prerequisites. J consumes the configured restrictions. Earlier changes protect their own behavior.
3. Keep A together, deliver A–I separately and leave J for the final PR. Use actual merge proof when another branch needs the code. Keep review holds.
4. Put lane settlement in H before removing the delivery limit. I reuses that decision for interrupted operations.

## Findings

### 1. Verify the successor, including partial writes

**High · consensus · verified · integration architect, adversarial tester, code quality.** `commands/crew/advance-release.ts:34–52,101–118` can discard a failed save or return before setting wrote. `commands/crew/continue.ts:113–137` can verify the previous cut against itself after an unavailable lookup. `commands/crew/crew-board.ts:98–107` refreshes only on a reported write. In phase 1 tie the result to the observed PR and predecessor. Exercise both a failed recording with the old branch still present and a successful write followed by a hold. Refresh before affected choices even on uncertainty.

### 2. Check every relevant hold

**High · unique-insight · verified · code quality.** `close/board.ts:26–36` selects one held change. Both unsupported replay and dependencies can wait behind the board in `record/next-group.ts:66–83,107–117`. `sync/send.ts:110–114` and `record/unsent.ts:33–36` preserve a common flag. Inspect all applicable causes in either order. Exempt only the proven self-wait and its dependent chain. Retain the ordinary delay and rejection cases.

### 3. Make recovery govern admission and handoff

**High · consensus · verified · flight software, integration architect, code quality, prior art.** `commands/crew/crew-board.ts:123–134` selects after reporting. `commands/crew/cloud-steps.ts:46–54` can prepare without a shared source. `plan/lane-delivery.ts:68–73` tests only open work and `crew/deliver-lane.ts:27–29` can ship independently. Use one shared plan history reader for the prior cut now in `commands/crew/continue.ts:39–51`. Keep Git out of the decision and the import direction enforced by `tests/runtime-boundaries.test.ts:139–144`. Apply the same verified layout before selection, dispatch and handoff in phase 2, including the last closing task. Keep independent lanes moving.

### 4. Preserve late evidence on older records

**High · unique-insight · verified · prior art.** `plan/delivery-history.ts:35–47,67–85,97–101` can credit a group with missing membership despite an uncovered later commit. `plan/ops/continue-branch.ts:14–16` inherits that answer. Extend `tests/release-credit.test.ts:171–190,232–237` with a proven late commit and absent membership. Retain legitimate historical credit for bare tasks. Require agreement through completion and continuation.

### 5. Respect pauses and approval identity

**High · unique-insight · verified · end user.** The original design overstated a pause. Repository `skills/spec/references/crew/rotation.md:5–9` preserves handoffs and babysitters. `one-spec.md:59–65,79` ties approval to the head. Preserve pauses across takeover and show the changed PR, affected consumer and continuing work. Check a push after approval and before transfer.

### 6. Separate the proposal from proof of acceptance

**High · consensus · verified · simplicity, prior art.** `plan/revision/save.ts:53–81` uses serialized preview contents and the current lastRevision. `record/confirmed.ts:31–46` and `record/git-history.ts:15–42` provide scoped history but no commit ID per document version. Extend that evidence as needed to prove one accepting commit across linked plans. Reuse the containment approach in `publish/save-send.ts:34–60`. Test two authorized equal additions and a retry after the second. Distinguish superseded contents from a missing receipt. Phase 3 owns publication edits, phase 4 exercises the boundary without a second implementation.

### 7. Close the claim race

**High · unique-insight · verified · principal engineer.** The check in `plan/revision/preview.ts:145–147` precedes publication. `claims/take-claim.ts:46–55` and `claims/remote.ts:37–40` update a different ref from `plan/revision/publication.ts:64–68`. The existing late claim in `tests/plan-revision.test.ts:179–210` precedes apply. Order intersecting edits and claims at origin and exercise both winners plus interrupted recovery in phase 3. Preserve unrelated claims.

### 8. Preserve readiness and describe actual changes

**Medium · unique-insight · verified · review lead.** The v2 revision preview predicted a pick of 3 while live v3 still required review. `commands/crew/proposed-readiness.ts:21–42` rebuilds state without the reviewed flag normally supplied at `plan/state-source.ts:37,64–66`. See `board/lanes.ts:130–141`. A second preview reported no needs for phases 7, 9, 10 and 11 while its affected rows contained merge waits. `plan/plan-diff.ts:24–25,87–89` projects only plain needs. Carry the review fact into predictions and render each kind of edge from the structured change. Neither prediction authorized work.

### 9. Enforce what the contributor actually runs

**Medium · unique-insight · verified · DX.** At the repository root, `.codex/hooks.json:5` and `.claude/settings.json:5` omit shell edits. `scripts/contributor-checks.ts:29–39` caps paths and filters runtime files. `scripts/phase-tests.ts:8–16,43–53` can omit architecture tests. `tests/runtime-boundaries.test.ts:111–121` allows impurities by filename. In phase 5 prove the tenth destination, shell fallback, configuration-only gate and an added violation inside an existing exception. Reuse normal CI. The author’s per-edit change remains unshipped.

### 10. Release independent observation work

**Medium · consensus · verified · simplicity, DX.** `commands/crew/crew-workers.ts:31–59` ties observation to launch construction. Narrow that capability with the current type and test mechanisms. Phase 6 uses the shared project reader, with no dependence on phase 3’s revision changes or phase 5’s general checkers. Phase 11 uses those checkers.

### 11. Make incremental releases feasible

**High · unique-insight · verified · integration architect.** Under `pr/groups.ts:62–80` a named crew groups ordinary lanes. In-memory validation of v3 using `crew/spec-branch-start.ts:30–42` rejected A–I shipping separately because F, H and I had plain cross-group waits. The corrected preview passes that validator and `ready/release-graph.ts` with zero loops, including the proposed group selection. This exercised the plan with no existing branch collisions. Keep same-branch completion for 2, merge waits for actual code consumers, and shared-file ordering only for overlapping work. No early release.

### 12. Require positive release evidence

**High · unique-insight · verified · adversarial tester.** With only retired code and an ask, `ready/ready-set.ts:53–57` admitted a consumer for both merge and deployment on active and closed fixtures. See `ready/refs.ts:41–53` and `core/spec-completion.ts:10–13`. Extend phase 7’s existing cases to cover empty qualifying sets. Keep plain completion semantics.

### 13. Begin the five-worker proof at selection

**High · consensus · verified · integration architect, prior art.** An in-memory exercise of `crew/scope.ts:22–33` and `crew/pick.ts:43–49,93–118` with five independent rows picked two in per-group mode. Shared layouts offered none to the board crew. `tests/simulator/computer.ts:138–146` and `tests/simulator/plan.ts:46–60` assume named runs. Phase 9 must admit all five through the picker with safe independent destinations. Use board-wide scope for per-group work and two named crews for shared branches. Preserve ownership, checkout conflicts and document ordering.

### 14. Prove progress through the blocking boundary

**High · consensus · verified · simplicity, flight software.** `crew/actions/tick.ts:33–40` awaits carrying before selection. `commands/crew/cloud-ports.ts:112–136` calls synchronous Git via `core/run.ts:62`. Phase 9 must demonstrate another delivery and eligible start while one destination is still blocked, including shared-document contention. Use a controlled runner and the real adapters.

### 15. Prove integration before relaxing serialization

**High · consensus · verified · flight software, principal engineer.** `publish/merge-back.ts:57–67,76–83,118–120` conflates count failure and zero. `crew/deliver-lane.ts:32–43` can accept the result. Test initial and snapshot saves, a genuine zero, peer advancement containing the earlier commit and real divergence. Keep unproven work and its claim. Move this protection into phase 9 before parallel delivery. Phase 10 reuses it.

### 16. Keep missing and later tips recoverable

**High · consensus · verified · adversarial tester, prior art.** `sync/cloud-tips.ts:14–35` retains the prior tip while `sync/round.ts:53–62` can advance project freshness. Reuse the presence distinction in `sync/tips.ts:25–44`. `crew/actions/carry-cloud.ts:74–104,134–137` reuses one observation. `commands/crew/cloud-ports.ts:156–165` and `tests/simulator/cloud-ports.ts:115–119` can finish cleanup after a lost deletion race. Push a correction during delivery, fail the follow-up read and transfer ownership. Require recovery without duplicate delivery or overwriting a replacement.

## Rejected or unverified

All 16 findings have verified grounding. The exact production incidence of the races remains unknown. No live host behavior, release or future fix was tested. The proposed group layout is a planning check only.

- **Superseded · verified · simplicity.** Serializing B and C would also avoid an editing collision. Separate their file ownership instead.
- **Superseded · verified · flight software and principal engineer.** Deferring the lane count fix to phase 10 would expose the concurrent caller first. Keep its broader reconciliation there.
- **Rejected · verified · prior art.** Scoped history is useful, but matching two independent document versions cannot prove one atomic transfer. Preserve accepting commit identity. A second receipt store and routine full-history scan lack a demonstrated need.
- No contradiction requires a new product decision. No permission to start, merge, change provider or deploy follows from a review.
