---
date: 2026-12-20
spec-phase-at-review: "1 · Publish plans faster"
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: interruption-recovery
---

# Review of command interruption and recovery

*Immutable review. The council corrections preceded the specialist pass.*

## Summary

Keep the approved five phases. All five specialists recommended corrections before execution. The main risk is mistaking an observation for a complete recovery. The commit can be on main while the local merge failed. A worker can look stopped while its next turn is on the way. Either sender can exit and leave the workspace blocked. Verify the next ordinary action as well as the first result.

Reviewed the live c7 plan v1, all 23 open tasks, in the main checkout at `675cdafd` using the pinned 2.97.21 package. The council covered simplicity, failure handling, the operator and developer experience (DX). Three delegates could run at once. All four seats finished before any specialist. No conflicting claim, required playbook, graduation candidate or external dependency surfaced. Phase 1 and phase 3 can start together after review. Groups B, D and E follow the shared-file order. No release or deployment wait was added.

## Forks put to the user

None. The corrections specify how to meet existing tasks. The deferred live babysitter remains with its owner.

## Resolved by the synthesizer

- Keep the approved outcomes, board tasks, order and PR groups. Put acceptance cases beside their phase rather than adding test-only tasks.
- Use exclusive creation for a new attempt and conditional updates for later evidence. Use existing stores and keep Git, attachment and worker input decisions separate.
- Keep the worker instructions in the overseer guide so phase 3 does not create another edit dependency. Treat existing disposable read caches separately from workflow state.

## Findings

All 15 findings below are verified against the cited paths or live plan and applied to the spec. Paths start at `skills/spec/tools/` unless specified. Verification identifies a contract gap or existing code path. The failure scenarios describe what the planned changes must prevent. They do not claim the incidents were caused by those scenarios.

### Faster publication

1. **High · consensus · verified · principal engineer, adversarial tester.** A child can finish while inherited pipes prevent the runner from returning. `core/run.ts:56–78` waits for exit and both streams. Wave 2 reproduced delayed closure. Require bounded discovery completion, reject incomplete evidence and prove the caller returns before the fixture releases the pipe. Keep other runner semantics.

### Git publication

2. **High · consensus · verified · code quality, prior art.** Concurrent legacy writers can both enter a push. Atomic replacement alone permits two senders. Follow `claims/atomic-file.ts:9–45` and the reservation sequence in `publish/managed-lane.ts:214–243` without adopting lane approvals. Count pushes and hook calls under overlap.
3. **High · consensus · verified · simplicity, adversarial tester.** The planning guard checks unpushed paths while snapshot creation reads mutable HEAD and can include previously pushed sibling docs. See `runtime/codex/ordinary-planning.ts:52–60`, `publish/snapshot.ts:90–129` and `tests/snapshot.git.test.ts:115–130`. Pin the original branch commit and verify actual snapshot paths against caller scope even after restart.
4. **High · unique insight · verified · failure handling.** `publish/publish.ts:53–59` returns a nested merge result. `commands/publish-docs.ts:27–37` proceeds to the branch push. Stop on a failed local merge and prove ancestry before the final push. Preserve an already accepted main commit.
5. **High · consensus · verified · principal engineer, integration, code quality.** Branch-policy saves enter `commands/push.ts:11–28`. Both clean and explicit conflict pushes reach `publish/resolve-docs.ts:66–89`, which currently suggests repeating an uncertain push. Include these routes and `publish/resolve-docs-sides.ts:12–30` catch-up in readback tests, preserving each caller’s hook, lease and scope policy.

### Restart and worker delivery

6. **High · consensus · verified · principal engineer, adversarial tester, code quality.** Abrupt exit bypasses cleanup in `workspaces/coordination.ts:186–251`. Admission at lines 64–89 and `crew/reservation-transaction.ts:76–84` can still encounter that marker. Test real sender interruption and subsequent independent admission. Reuse ownership checks from `workspaces/interrupted-launch.ts:34–95` without treating a message as a launch.
7. **High · consensus · verified · simplicity, failure handling.** `runtime/codex/worker-message.ts:120–130` checks then requests delivery. `runtime/codex/probe-rpc.ts:122–126` calls back after send. Establish one pending attempt before possible delivery. Race same-owner calls and interrupt before the callback. Reconcile without resending.
8. **High · consensus · verified · integration, prior art.** Unknown fields break `crew/reservations-document.ts:43–51,77–83`. Strict inventory rejects extra crew files in `crew/machine-participants.ts:17–26,72–86`. Use separate assignment-keyed evidence like `crew/pickup-evidence.ts:13–17` and exercise an older peer.
9. **High · unique insight · verified · adversarial tester.** At capacity, an old terminal turn can enter the stopped set while a resume remains uncertain. Check pending evidence again during allocation in `crew/ordinary-recovery.ts:16–52`, `runtime/codex/native-crew.ts:84–126` and `crew/ordinary-capacity.ts:112–122`. Keep the slot charged across runs and transfer.
10. **High · consensus · verified · operator, integration.** A listed worker can stall `runtime/codex/scan.ts:39–46` before per-worker checks in `runtime/codex/native-crew.ts:151–166,198–229`. Exercise both failure positions. Prove a permitted peer action finishes while the read is outstanding. Report what actually continued and preserve previously verified acknowledgements.
11. **High · consensus · verified · DX, code quality.** The active fixture returns the original input and calls delivery with an empty check in `tests/crew-native-host.test.ts:89–104,293,336–348`. First input and turn summaries miss steers. Test ordered item pages at the helper and use ordinary controller dispatch for authority, transfer and recovery.
12. **Medium · consensus · verified · failure handling, DX.** Original phases 3, 4 and 5 named the same native guide, while v1 orders 4 before 5 only among those three. Existing `skills/spec/native-entry.md:128–130` already preserves uncertain sends. Put added recovery guidance in `skills/spec/oversee-crew.md`. Keep phase 3 independent.

### Local progress

13. **High · unique insight · verified · DX.** `skills/spec/SKILL.md:43–46,214` and `skills/spec/status.md:13–24` allow a missing pack to lead to a fetch. Exercise the actual stdin entry and visible terminal result for a frozen miss. Preserve valid phase hints, local hits and live defaults.
14. **Medium · unique insight · verified · code quality.** `mainline/base-cache.ts:14–32,50–60` manages derived documents. `commands/context.ts:175–182` with `plan/plan-version.ts:50–68` can consume a plan-change notice. Allow existing derived cache maintenance. Check cold reads and preserve unseen notices and authoritative state.
15. **Medium · unique insight · verified · prior art.** `record/ref.ts:25–29,135–150` reads Git objects. In a disposable blob-filtered clone, Git 2.54.0 ran a fetch during `cat-file --batch`. The local policy in `runtime/codex/record-status.ts:35–38` returned missing with no transport. Cover this boundary on both hosts, including the separate GitHub fallback in `core/run.ts:104–109`.

## Rejected or unverified

No unverified panel finding drove a change. The precise internal cause of the historical CLI stall, a worker teardown race and any speedup for a complete save remain unproven. The disposable Git probe tested the underlying command only. No implementation, live worker intervention or release was attempted.
