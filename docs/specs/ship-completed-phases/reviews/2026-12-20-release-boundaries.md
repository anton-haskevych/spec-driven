---
date: 2026-12-20
spec-phase-at-review: 1 Catch release loops before assigning work
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: release-boundaries
---

# Review of release boundaries

Immutable review of card c6, live plan v1 and the working checkout at 7c8f3a95. Paths below start at `skills/spec/tools/`. Verification means inspection of the cited caller or contract. The proposed behavior still needs implementation and testing.

## Summary

**Fix, then proceed.** Keep prevention independently shippable. The most important question is when an observation becomes safe to act on. A tick can report a change after it launched work. A handoff can put incomplete work on the branch. A green review hold can outlive the sitter. Each decision needs evidence at the point that actually changes the plan, branch or assignment.

Four council seats examined simplicity, reliability, operator experience and developer experience (DX). All five specialists then reviewed the corrected spec and recommended proceeding with fixes. Three native slots were available at a time. No missing results. The plan had no assignments, approvals or incoming external blockers. The independent crew's claims are outside this review.

## Forks put to the user

None. No graduation candidate or change to the approved sequence, deliverables, roles or shipping authority. All 22 tasks remain open. No phase was parked by this review.

## Resolved by the synthesizer

| Decision | Reason |
|---|---|
| Use an overseer-owned park to bootstrap this spec | The installed scheduler has no merge edge yet. The existing park permits A's sitter to work. |
| Share one evidence rule from A onward | A needs single-release proof before B adds repeated delivery. |
| Reuse controller waits and retirement receipts | New owners and alternate loops would split recovery between two systems. |
| Test ordinary writers on both hosts | A private adapter can pass without exercising the command that changes origin. |

## Findings

### Release A and its handoff

1. **High · consensus · verified · simplicity, reliability, DX.** `ready/ready-set.ts:42–49`, `crew/pick.ts:78–91` and `commands/crew/tick.ts:137–157` let B start on close-out. Use the phase 2 park before refill, verify merge on main and integrate main before editing. See `pr-opening.md`.
2. **High · unique-insight · verified · simplicity.** `crew/completion.ts:37–43` accepts held green delivery. `plan/docs/pr-doc.ts:14–24` lacks task membership. Record the producer's exact work at submission in 1.2 and verify actual merge independently. A later task cannot inherit that proof.
3. **High · unique-insight · verified · reliability.** `plan/plan-diff.ts:19–31` tracks task IDs and `commands/crew/tick.ts:116–157` can refill before its notice is read. In 1.4 defer affected picks until changed text, dependencies and layout have been inspected. Recheck at dispatch.
4. **High · consensus · verified · DX, prior-art-reviewer.** `crew/pick.ts:72` skips task phases, `commands/crew/controller.ts:43–54` excludes ticks and `crew/wait-project.ts:123–126` restricts an empty roster to pending edits. Give the authorized owner the ordinary evidence update. In 1.7 use the same bounded wait for a known follow-up, wake on published evidence (`crew/wait-board.ts:27–41`) and prove one eligible launch.
5. **High · consensus · verified · integration-architect, code-quality-reviewer, prior-art-reviewer.** `commands/crew/tick-refill.ts:188–206`, `crew/edit-scope.ts:63–91`, `crew/managed-tick-picks.ts:70–79` and `plan/revision/transfer.ts:116–121` enumerate edges separately. Carry merge references through edits, incoming waits, parks and publication checks. Exercise a changed cross-spec producer and an unaffected sibling in 1.2–1.4.
6. **High · unique-insight · verified · code-quality-reviewer.** Both `commands/crew/proposed-readiness.ts:55` and `commands/crew/readiness.ts:71` default to combined shipment. `ready/build-order.ts:131–150` suggests groups for deployment waits. In 1.3–1.4 compare the same proposed groups through both predictions, start and first pick, then retain the saved layout.
7. **High · unique-insight · verified · adversarial-tester.** `plan/record-tick.ts:20–34` chooses evidence before send. `plan/intents.ts:55–89` replays against `plan/ops/tick.ts:35–60`, which follows an ID that moved. In 1.6 revalidate the obligation before replay effects and at the new tip. A queued code commit cannot close an installed check.
8. **High · consensus · verified · principal-engineer, integration-architect, adversarial-tester.** `plan/revision/preview.ts:64` protects deployed work. `plan/ops/task.ts:28–39` retains the date on add and `plan/state-source.ts:70–71` treats that date as done. Preserve deployed history, direct new obligations to successors and surface existing contradictions. Distinguish a merged-only producer in 1.6 and 3.3.
9. **High · unique-insight · verified · principal-engineer.** `runtime/writer-contract.ts:78–99` checks local installation state. `plan/pr-sync.ts:121–141` preserves extensions yet can credit every lane. Before publishing new semantics, demonstrate that old participants cannot bypass them, including another clone. Use existing scoped checks where effective. Withhold only unsupported operations. Apply in A and B.

### Release B and recovery

10. **High · unique-insight · verified · prior-art-reviewer.** `crew/worker-progress.ts:15–20` hashes the phase and questions. `commands/crew/tick-retire.ts:30–50` compares snapshots. In 2.1 confirm a direct write under the existing closing receipt before retirement, then recheck against the expected post-write state. Recover across interruption without masking another edit.
11. **Medium · unique-insight · verified · prior-art-reviewer.** `publish/handoff-docs.ts:7–45` compares selected documentation and `crew/worker-progress.ts:46–63` tolerates changes on conflict paths. Reuse their Git plumbing and `core/merge-tree.ts:7–17`, with stricter content attribution in 2.3. Test unrelated content inside a legitimate conflict.
12. **High · unique-insight · verified · adversarial-tester.** `playbook/settings.ts:16` permits rebase and `pr/actions/merge.ts:46–52` can stamp a configured method on an external merge. In 3.4 require actual head and destination evidence for rewritten history. Preserve extra work even when the PR merged.
13. **Medium · consensus · verified · principal-engineer, adversarial-tester.** `plan/ops/continue-branch.ts:27–32` refuses a pre-existing `pr23` for PR 23. In 3.1 and 3.4 separate identity from storage. Keep stale-plan refusal in `tests/continue-branch.test.ts:62–74` and recover a proven unrelated collision on a fresh plan.
14. **High · consensus · verified · reliability, integration-architect.** `commands/claim.ts:65–101` uses `claims/remote-take.ts:40–61` and `claims/remote.ts:25–30`. A claim-only lease cannot order a competing hold. Serialize the ordinary take and preparation on published state in 4.1–4.2. Cover retries and offline attempts in two clones.
15. **High · unique-insight · verified · integration-architect.** `commands/claim-push.ts:9–18`, `commands/push.ts:15–26` and `pr/actions/open.ts:118–130` can save checkout HEAD. Check the sealed candidate before every such write, skip redundant pushes, and test a stale sitter checkout in 4.2–4.3.
16. **Medium · unique-insight · verified · operator.** The original design described a held PR before creation and potential continuation after merge. `commands/crew/tick.ts:143–157` can immediately refill. In 4.1 and 4.5 report actual effects, the owner of a blocker and whether recovery or work started. Check a second tick and takeover.
17. **Medium · unique-insight · verified · code-quality-reviewer.** `runtime/codex/ordinary-crew.ts` and `commands/crew/tick-refill.ts` already span 256 and 288 lines. Keep decisions in shared, typed functions. Extract only touched logic and reserve Git fixtures for observable boundary effects. Apply throughout.

## Rejected or unverified

All 17 findings entered the plan guidance. None relies on a claimed live incident. Two proposed mechanisms were superseded during verification. A one-tick skip cannot span review. The atomic release in `claims/managed-store.ts:167–200` is a precedent only. Testing it alone would miss both ordinary callers (`dispatch.ts:80,112`). No new approval, blanket migration or live worker intervention follows from these findings.
