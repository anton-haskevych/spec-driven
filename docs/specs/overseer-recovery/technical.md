# Recovery through the existing crew workflow

The [architecture contract](architecture.md) governs the full spec, including the seven enforcement commitments. Sections 1–4 below describe how phases 1 and 2 handle the original incident. Preserve that behavior as the later phases replace individual readers and callers. Existing names identify starting points. The [investigation](research/2026-12-28-wave-2-coordination.md) distinguishes operational evidence, simulations and hypotheses.

Use the [caller map](research/2026-12-27-wave-1-recovery.md) and [fixture notes](research/2026-12-27-craft-crew.md) for the baseline. Paths below are relative to `skills/spec/tools/` unless stated otherwise.

## 1. Keep the cause through both callers

`commands/crew/continuation-plan.ts` returns the usable published snapshot or a specific hold from `currentPlan`. The same check applies at the initial read, after merge observation, after merge proof and during final verification. `advance-release.ts` carries `needsRefresh` separately so a hold after a possible write still invalidates scheduling choices.

Keep the existing `Continued` alternatives. Carry a reason and the supported next action within `held`. Keep `published` and `nothing-left` as the only successful outcomes. Both direct `ship-crew.ts` and requested-release `advance-release.ts` must handle each result. A hold can never produce “The next branch is ready.” Render an actionable final line for direct commands, which return text. Keep the reason available before rendering so decisions never parse English.

| Evidence | Action | Example final line for the agent |
| --- | --- | --- |
| Ordinary applicable unsent change | Wait for the sender and reread origin | `Waiting for board change #38 (task 18a.1). Keep supervising. Recheck crew continue --spec example after the update.` |
| Remote unavailable | Preserve work and retry the read through the normal wait cycle | `Board unavailable. Check record status and recheck when origin answers.` |
| A send may have landed | Verify the existing attempt before further writes | `Publication unconfirmed. Recheck this run with crew continue before launching.` |
| Rejected completion or contradictory evidence | Inspect the saved change and task, keep the affected delivery on hold | `Task 18a.1 differs on the shared board. Inspect the retained change before crediting it.` |
| Wrong owner, stale plan, paused or finished run | Explain that particular condition and follow its existing rule | `Another session took this crew over.` |

Retain the actual change number and last error when known. Omit unavailable facts. Keep the existing instruction for a specific repair such as recording a PR merge. Never report that a remote was updated because a process exited successfully.

In the requested-release path carry the observed PR number, head, merge and previous cut through `savePr`, `carryOn` and continuation. The old branch containing its own base cannot prove a successor. Verify that this PR’s merge is recorded and the corresponding new cut exists or that the release settled with no remaining shared work. A lost save reply can still have a proven result. Retain the failure otherwise.

Return whether the board may have changed separately from the outcome of each step. Propagate it through `advanceRelease` and `tick-release.ts` even when the first step returns a problem. In `crew-board.ts` refresh before completion, delivery or selection can use affected facts. Hold those choices if refresh fails.

## 2. Follow an outstanding change

1. Check session, run, scope and published plan eligibility through `ship-crew.ts`, `releasing-crew.ts` and `continue.ts`. Read the published view from `readPlansNow`. The ordinary view can include local edits. Protect unreadable and ambiguous evidence.
2. Retain the distinction from `close/board.ts` in `crew/worker-progress.ts`. Preserve the text interface for selection, release contents and completion. Identify the pending operation using the existing change record, including indirect card coverage. Keep the relevant phase, task and expected evidence when it is a completion. An unknown change cannot be treated as a confirmed pending completion.
3. For an ordinary unsent change, use the existing sender and its bounded wait for the affected change only. Reuse `record/changes-here.ts` and the selection pattern in `plan/send-first.ts`. Do not wait for unrelated projects, drain every change or enqueue a second completion. Preserve the existing exemption for work waiting on this very release. A board-dependent hold or unsupported change needs its actual diagnosis.
4. Reread the live published view. A missing queue row, an elapsed timeout and a locally checked task each fail to prove delivery. Verify the expected task and its evidence or an already accepted equivalent. Inspect displaced work and the worker’s retained commit on a mismatch. Never tick, discard or award credit by inference. If an older sender lost the record, reconcile from the assignment, branch and board before proceeding.
5. If still pending, return the scoped wait and keep the overseer in its loop. Use the existing short `crew wait --spec example --timeout 20s` while tracking a pending update, service normal ticks and revisit the unresolved continuation even on timeout. Coordinated waits can suppress board events. Do not rely on another user turn, a repeated identical notice or the default 30-minute heartbeat. When the same cause persists, inspect sender status and retained changes. Respect the sender’s own backoff. Retry a write only after evidence changes or a documented recovery establishes that it is safe. Report a concrete blocker once when only a person can resolve it.
6. On re-entry check current authority and plan again, including before merge observation or proof writes and after an intervening wait. If the plan changed, recompute from the new state. If another session took over, the old session stops. The successor uses the published plan and outstanding worker evidence. Keep the guarded atomic push, empty branch lease, board lease and branch ancestry readback. Never queue the branch creation or replay an unknown launch.

The wait above belongs to the foreground overseer. Background passes remain free to supervise workers. Only work eligible under the existing publication, claim, capacity and dependency checks may proceed. A pending plan change can legitimately hold several phases of that spec.

Inspect all applicable rows through the sender’s existing attribution and replay rules. The first pending row is a display shortcut. A held flag can also represent an unsupported command or an earlier blocked change. Exempt only a proven wait for this release or a chain proven to depend solely on it. In either row order, a second unknown hold stays visible and blocks the affected write. Do not parse a stored message to classify it.

## 3. Recognize the next batch early

Use the named crew’s first ordinary tick after start, resume or takeover and its subsequent delivery checks. In `commands/crew/crew-board.ts` give a recorded release its existing turn first. For a running named crew with a readable, current, offered plan, inspect the published default PR and unfinished groups before the per-group finished and assigned filters in `delivery.ts`. Reuse `unfinishedGroups` from `plan/ops/continue-branch.ts`. Include done work without shipping evidence and lanes omitted by an earlier release.

A merged default PR, no active shared branch and remaining named code work are a **candidate**. The tick can flag the candidate without fetching Git history per group. A missing branch alone proves nothing. Keep ordinary independent delivery, board-wide crews, active releases, closed unmerged PRs, completed plans and paused runs on their current paths. Do not require every lane to carry the last PR number.

    Published candidate → one notice to the overseer
        → foreground crew continue verifies prior layout, merge and remaining lanes
            → verified branch     → refresh the board and resume handoff
            → no shared work left → continue ordinary independent delivery
            → waiting             → follow the affected change
            → conflict            → inspect the specific evidence or decision

Move the prior-cut lookup from `commands/crew/continue.ts` behind one shared plan history reader. Supply its evidence to the pure layout decision and reuse it for continuation and delivery. Preserve the previous ship-alone choices. Do not infer a shared history for an independent PR. If history cannot be established, explain that uncertainty, leave the layout untouched and keep independent work eligible. Avoid recurring action prompts for unchanged findings. Keep a background or preview pass observational for this operation. A new notification is not a release request.

For a confirmed shared delivery gap, surface continuation before competing advice to clear dependencies, rename groups or open a lane PR. Keep distinct missing-merge warnings outside that case. Use `continuePlan` to retain group identity, approvals, tasks and valid assignments. Refresh the board after publication before relying on the new layout. Preserve active cloud sessions and deliver through the existing merge-back path. If the verified layout truly cannot deliver the work, use the existing targeted correction procedure.

Check the same case in `plan/lane-delivery.ts` and `crew/deliver-lane.ts`. Close the last open task after merge, before the next branch exists. The absence of open tasks cannot authorize shipping alone. Share the unfinished-group decision and verify the previous cut’s exclusions once. Keep the lane and claim until the required handoff is proven. Contrast a genuinely independent lane and an unknown layout.

A notice cannot prevent an incorrect start in the same tick. Use the candidate before `finishIfDone` and selection. Carry the affected hold through dispatch, including background work. With a free slot and a reused checkout, start only proven independent lanes until the base is verified. Recheck the base at placement. Existing workers retain their assignments.

## 4. Instructions and limits

Scope the exception to a crew overseer handling a documented recovery. Align `skills/spec-oversee-crew/SKILL.md`, the shared skill, native entry and capabilities with `oversee-crew.md` and `references/crew/one-spec.md`. Keep the detailed actions in the crew guides. Both hosts must distinguish a refused action from loss of the assignment. Do not relax writer protection, approval rules, unrelated modes or explicit stops.

A correctable startup cycle may use the documented correction before launch. A failed start known never to have been sent follows normal scheduling. An uncertain start or message is checked against its original destination. Repeated trouble on one worker warrants diagnosis and a scoped question when needed. Never switch providers, authorize an early release, merge a held PR, invent an approval or pause the entire crew solely because one worker needs help.

No new user command, stored recovery queue, hub schema, host adapter, timer service or launch permission is required for the original recovery path.

## 5. Integrate the wider changes

Keep delayed delivery and recovery before regrouping in group A. B and C remove the need to start a review over, first by separating reviewed effects and transaction identity and then by fixing the conflicting project observations. D prevents broken imports and accidental capabilities from returning. E separates reads from launches. F and G protect dependent starts and isolate workspace failures. H moves slow delivery out of scheduling. I settles uncertain effects. J removes the old ways around the shared decisions.

Each change must preserve the existing caller's successful route and deliberate holds. Use the normal actor and native command on both hosts. The simulator uses the production decisions and independently advances the local, remote and provider observations. Extend existing coverage when it already models the failure. Keep new infrastructure out of the installed package unless a real runtime dependency requires it.

### Review publication contract

`plan revise` reads the plan in its current home. Preview leaves the sender idle.
`decideRevision` owns effects and graph validation. `saveRevision` rechecks those effects against each leased board view and checks outstanding edits separately. Only published state supplies the record patches.
The identity covers the ordered request, original base, destination, reviewed subjects, dependency facts and outputs. Summary and readiness are advisory.
An accepted board plan stores the key in `lastRevision`. A paired publication appends a colon and the document commit ID.
Recovery reads older ordered receipts and searches the changed spec documents for a common accepting commit. It verifies the original file output before reporting later edits or a pending checkout.

## Verification

Use the [existing fixtures](research/2026-12-27-craft-crew.md). Keep both process runners isolated. Control publication explicitly so automatic fixture flushing cannot erase the delay.

| Scenario | Required observation |
| --- | --- |
| Ordinary completion delayed beyond the first check | Exact pending reason, no premature publication, eligible independent work continues. After publication, one verified branch and one successful handoff. |
| Queue clears after rejection or read failure | No false credit or duplicate worker. Retained work and a specific diagnosis remain visible. |
| Release-dependent hold | Existing continuation still ends the release without waiting on itself. |
| Merge observed by number, save fails and branch lookup is unavailable | The old branch remains. No success until the exact successor or settled release is verified. Recover once when evidence returns. |
| First step saves the merge, then continuation waits | The scheduler discards stale choices and rereads the board even though the step reported a problem. |
| Pause or takeover during a wait | No further action by the old owner. Transfer preserves a pause. Existing handoffs can finish. Only an authorized resume permits another start or continuation. |
| Lost response after a successful push | Existing branch verified. No second branch, duplicate PR or changed assignment. |
| Resumed crew with unfinished and assigned groups | Recovery appears before regrouping. Original groups and real dependencies remain. Independent delivery and requested releases keep their paths. |

For the behavioral replay use a disposable local origin, an isolated board and simulated providers. Give a fresh overseer only the request in [design](design.md#one-request-from-start-to-review) and ordinary skill context. Use two starting states so early recovery cannot hide the delay path. Capture the conversation and resulting branch, assignment, task and review state. Require no rescue prompt, no duplicate send and no unauthorized change. A scripted caller test proves tool behavior only. Record any unobserved agent or hosted behavior explicitly.
