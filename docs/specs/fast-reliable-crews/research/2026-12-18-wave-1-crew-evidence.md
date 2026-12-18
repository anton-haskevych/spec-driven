---
date: 2026-12-18
wave: 1
lens: implementation
slug: crew-evidence
brief: product-brief.md
---

# Release the right assignment from verified work

*Immutable prep snapshot. Source baseline 2.95.0, commit `50e1759f`. Code paths below are relative to `skills/spec/tools/` unless qualified. These are research findings, not shipped changes.*

## Verified

### Why subtraction comes first

Anton asked, “I don't want to add additional logic on top of it. I want to remove this logic”. The ordinary crew must answer three distinct questions. Did the assignment finish its work? Can the checkout safely pass to another worker? What should the next person know? Completing the first does not settle the other two.

| Incident | Observed evidence | Implication |
|---|---|---|
| Competition Directory 1a, December 18 | One assigned Codex turn, 295 items. Item 260 described a publication hold. Work continued. Item 295 reported completion. Both were marked `final_answer`. The board had four completed tasks and a handoff from the assigned session. The lane had the pushed handoff `2009da1c79`. | In a replay of the item types and order with synthetic text, 2.95.0 kept the newest text and set `finalLatest` true, yet returned no verified final. Removing just the duplicate-label veto in memory returned the last report. That experiment exercised parsing, not permission to release. |
| Same 1a, separate hold | The assignment forbade merging to main. The worker pushed its lane and retained its claim. All nonblank additions in its six handoff files later appeared on main at `e69ece4557`. The overseer verified publication and shutdown, retired 1a and launched 2a on the same worktree. | Removing the label veto alone would still leave a claim. Verify the actual published work even when incorporated under another commit. A real hold must survive. The launch alone proves nothing about 2a completion. |
| Earlier 1a and 8b | An earlier 1a stopped before claim with a workspace conflict. All ten command strings used syntax rejected by the shell classifier. An 8b worker received steering during its assigned turn. | Shell punctuation cannot establish effects. Separate extra inputs in an existing assignment from a different assignment. Do not borrow another turn’s authority. |
| Lead Alerts 14 and Website Posts | Claude 2.94.1 saved a starting reservation at 13:51:27 and created the branch at 13:51:43. Website Posts edited dependencies during launch. At 13:52:13 the crew reported uncertainty. The reservation still pointed at the repository with no job. | The generic diagnostic hid the exact failing operation. An isolated 2.95.0 lease probe reproduced both bind and cancellation refusal while a separate writer was active, then successful cancellation after it ended. This tests the contention mechanism, not every incident detail. |

### What blocks completion

- **Message labels.** `runtime/codex/worker-observe.ts:124–165` reads newest first. It already knows the newest item and retains its text. It throws away the verified report for a second final label or an unphased message. `runtime/codex/native-crew.ts:80–95,211–219` requires the final and repeats the text check. This rule shipped in 2.90.0 (`b92f5c1f`). Receipt-only trial checks predate it. The [original private trial](../../codex-runtime-support/research/phase-6/2026-12-13-crew-groups-results.md#first-native-lane-handoff-and-controller-readback) had to distinguish a verified handoff from misleading prose. The ordinary deployment inherited an extra veto.
- **Do not generalize across protocols.** `runtime/codex/worker-shutdown.ts:52–90` checks processes, terminals and helpers. `worker-activity.ts:70–93` separately constrains helper replies. Distinguish evidence a helper stopped from evidence it returned a requested result. Keep exact reply contracts for explicit decisions and reviewers (`active-turn.ts:30–44`, `reviewer-receipts-native.ts:84–99`). Ordinary observation already checks the original assignment despite same-turn steering. A later turn can still invalidate command authorization and shutdown (`ordinary-crew.ts:115–128`, `native-crew.ts:56–60,88–91`). Do not conflate the two.
- **Report formatting.** Claude reads only assistant text after the last prompt (`sessions/transcript.ts:27–44`). Both hosts reach `crew/close-out-run.ts:44–99` and `crew/close-out.ts:18–28`. Codex validates a rigid line before the lane commit fallback at `crew/lane-close-out.ts:39–46`. A missing report can produce repeated requests to a Claude worker at `crew/tick-step.ts:34–41`. Line fields also drive continuation and notices. Removing those consumers blindly loses behavior.
- **Claims.** The ordinary worker instructions in `../handoff.md:160–182` put publication before release. `commands/claim.ts:46–52,158–172` verifies the actor and mirrored removal. `runtime/codex/ordinary-crew.ts:55–60` excludes controller release. `crew/worker-progress.ts:60–75` checks checkout, claims, board and ancestry. It cannot prove documentation reached main by itself.
- **Failed pickup.** `runtime/codex/ordinary-history.ts:20–39` recognizes a literal error, permitted command spellings and punctuation. Current clean state alone cannot rule out a previous take and release. `tests/crew-recovery.test.ts:33–65` captures this distinction. Do not replace the allowlist with another shell parser.

### Independent launch and transfer

- `runtime/legacy-writer.ts:51–90` wraps both hosts. Only an identified pickup and a distinct launch can overlap under `crew/pickup-scope.ts:11–46`. `workspaces/coordination.ts:39–80,181–232` can reject either arrival order. Preview and tick also filter before selection (`commands/crew/tick-refill.ts:76–138,170–174`). Direct launch bypasses selection (`commands/crew/launch.ts:14–23`). An exclusive metadata update and a disjoint plan edit need separate consideration at both entry and commit.
- `commands/crew/launch-session.ts:52–101` reserves before placement, marks dispatch uncertain before writing the brief, then attempts launch. Thrown setup errors can escape cleanup. Cancellation loses the target at `crew/reservations.ts:143–155`, and Codex cancellation after binding can fail the starting-state guard. Missing run entries can be restored from matching receipts (`crew/ordinary-picks.ts:43–58`). A verified stop can free machine capacity even while the target remains unavailable (`crew/ordinary-capacity.ts:100–140`).
- `crew/overseer.ts:11–27` maps a visible idle owner and an unseen Desktop owner to the same refusal. Claude parked sessions have a successor to follow. The Desktop fallback observes the caller only (`runtime/codex/native-crew.ts:121–160`, `desktop-caller.ts:18–35`). The CRM reassignment used a conditional owner-only replacement after collecting both handoffs. It proved a fresh caller can resume the run, not that the plugin has a native transfer path.
- `commands/crew/overseer.ts:36–61` can start a branch before replacing the run. The run generation includes runner, machine and host identity (`crew/background-admission.ts:28–37`). Rewriting an owner cannot automatically migrate workers between hosts. Status, readiness, phase notices, worker pickup, release, wait and repeated tick must retain the same scope.

## Reuse

1. Remove message vetoes from ordinary completion first. Keep assigned identity, shutdown, Git, plan, release and publication checks. Treat old reports as useful context. Separate failure to start, partial work, completion awaiting publication, and safe release. Preserve real questions, review holds and PR policy.
2. Reuse the exact reservation comparison, launch key, conditional run-file replacement and six-slot decision. Independent preparation can overlap. Two writes to the same file still have to preserve each other. No new retry loop or permanent service.
3. Use the owner's prior conversation where available, plus run, board, handoff, branch and claim evidence. Retain approvals only within their original scope. Never treat a forwarded note as new permission.
4. Exercise the actual Claude and Codex paths. Start from `tests/crew-ordinary-git.ts:169–190`, `crew-check.git.test.ts:56–78`, `crew-pickup.test.ts:55–97`, `crew-reservation-race.test.ts:97`, `crew-overseer-command.test.ts:23–85` and `desktop-caller.test.ts:14–25`. A private trial alone cannot verify ordinary behavior.

## Neighbors

The graph check plus each open neighbor's guide identified **related** work, with no required predecessor or supersession.

- [Overseer delivery](../../overseer-delivery/CLAUDE.md) supplies shipped startup, recovery and capacity behavior. The graph reports it open, but the board records PR #93 merged at `3eefbc21`. This spec covers observed failures after delivery. Keep the deferred event work separate.
- [Fast tests](../../fast-tests/CLAUDE.md) owns suite-wide performance and debt baselines. Reuse its checks. Coordinate shared scanner/CI edits instead of taking over phase 9.
- [Safe to close](../../safe-to-close/CLAUDE.md) owns publication and close diagnostics. Reuse its evidence. This spec owns whether the crew can release a particular assignment.
- [Codex runtime support](../../codex-runtime-support/CLAUDE.md), [Overseers never stall](../../overseers-never-stall/CLAUDE.md) and [Faster execute context](../../faster-execute-context/CLAUDE.md) inform compatibility, wake behavior and avoiding repeated setup. Explicit ownership transfer is separate from fairness or automatic wakeups. Preserve finished single-spec, board and PR workflows.

## Still open

Which authoritative facts can replace each report field, prove failed pickup and allow a stopped worker’s claim to be retired after someone else publishes? Where can a former controller still act? What evidence separates abandoned preparation from a request that may have reached a host? The next wave targets these gaps and records the performance, command and prevention baselines.
