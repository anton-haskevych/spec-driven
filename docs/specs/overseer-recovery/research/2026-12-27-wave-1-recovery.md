---
date: 2026-12-27
wave: 1
lens: implementation
slug: recovery
brief: product-brief.md
---

# When the overseer can continue

Source of record for the [approved brief](../product-brief.md). Reviewed origin/main at `cf829a8fa` on December 27. Paths below start at `skills/spec/tools/` unless marked otherwise.

## Verified

- In the reported session a cloud worker finished after an earlier integration PR had merged. Local save at 04:42:47 Pacific, generic hold at 04:44:23, overseer stopped at 04:44:39, board update at 04:45:35, successful continuation at 04:46:23. The person restated the assignment. No new authority was needed to continue. A pending write was present during the first call. The message cannot prove which check returned first.
- Earlier, the overseer changed 15 phase assignments to 12 new PR groups. Replayed the original board from before this revision in memory through `record/view.ts` → `readWritablePlan` → `readSpecPrDocs` → `continuePlan` with the eventual branch intent. The planner reset the default and all 12 original group records and changed zero phase documents. This verifies planning only. The original session exercised publication on the renamed groups.
- `plan/pr-sync.ts:178–206` closes out the shared layout at merge. A surviving crew resumes through `commands/crew/start-crew.ts:55–61,81–97` without a fresh branch setup. A missing shared branch can also be ordinary independent delivery. `commands/crew/delivery.ts:35–64` omits assigned or unfinished groups. `crew/release-check.ts:60–69` suggests checking missing work on main before clearing a dependency. The explicit continuation hint may first appear during handoff at `plan/lane-delivery.ts:68–73`.
- `commands/crew/continue.ts:86–109,158–159` discards the reason and conflates missing evidence, paused, stale and finished plans. `close/board.ts:26–36` retains a change number and any last error. `crew/worker-progress.ts:14–23` keeps the number only. Tick selection, completion and release checks use this same helper at `commands/crew/tick-selection.ts:151–169`, `crew/completion.ts:69–82` and `crew/read-release-contents.ts:63–64`.
- The Codex alias at `skills/spec-oversee-crew/SKILL.md:12`, shared `skills/spec/SKILL.md:34,67,115` and `skills/spec/native-entry.md:20` say to stop. Yet `skills/spec/references/crew/one-spec.md:28,69` assigns correctable startup cycles and continuation to the overseer. In `skills/spec/oversee-crew.md:129–131,191–196` a repeated failed start can pause everyone while a worker question holds only affected work. Ordinary results are text even on exit zero.

## Reuse

- `commands/crew/crew-board.ts:98–133` reads the world, handles requested releases and selects work. `commands/crew/tick-release.ts:27–36` and `advance-release.ts:34–50,110–118` already separate background notice from foreground action. That path requires a saved release. Direct `ship-crew.ts:26–39` saves no retry. `wait-crew.ts:68–100` suppresses ordinary board events during coordination. Unchanged findings need not wake it (`crew/rules/heard.ts:43–57`). A short bounded wait is available. A heartbeat alone cannot prove publication.
- `plan/send-first.ts:7–19` and `record/changes-here.ts:58–62,95–107` can give selected changes a chance to leave. The check stops early on a remote problem. It can also report nothing after a read error. Never block continuation on the change whose release it must end. Never infer success from disappearance. Check the live published view in `plan/read-plans.ts:82–88,150–153`, compare the affected task and evidence, and consult retained changes in `sync/send.ts:93–114` and `plan/displaced-changes.ts:40–45`. Local display may already say done.
- Keep `plan/ops/continue-branch.ts:13–46` for work still to ship. Use the existing layout, PR and ancestry checks, conditional atomic write and branch readback in `commands/crew/continue.ts:39–65,125–180`. `releasing-crew.ts:14–16` checks the running owner before push. Merge observation and proof happen earlier. Inspect current authority again on re-entry. Never replay an uncertain launch or message (`crew/actions/launch.ts:66–73`).
- Ledger lessons in `docs/specs/_ledger/` apply here. `gotcha-old-senders-discard-refused-ticks` rules out using absence as proof. `gotcha-a-registered-plan-runner-is-queueable` explains why the atomic branch operation stays outside the queue. `gotcha-squash-merged-branch-is-not-an-ancestor` and `gotcha-spec-ts-exits-0-on-refusal` explain why naive ancestry or exit status can mislead.

## Neighbors

Checked file overlap with the installed graph and read the matching spec guides. All are related. The shared behavior already exists on main. No prerequisite release or replacement of another spec is needed.

- `ship-completed-phases` owns requested releases and the existing continuation operation. Preserve its release-first order, merge evidence and holds.
- `overseers-never-stall` owns scheduling and wakeups. `fast-spec-operations` owns local saves and sending. Keep routine scheduling separate from the overseer's decisions.
- `overseer-delivery` covers startup and replanning. `fast-reliable-crews` covers assignment and transfer. Respect existing ownership and protect delivered work.
- `cloud-workers` and `cloud-worker-choice` cover delivery and provider choice. Preserve the selected provider and concurrency limits.
- `workflow-context` governs what both hosts read. Limit recovery guidance to crews and keep other workflows' stops intact.

## Still open

The real incident did not exercise a takeover while waiting or a rejected update. Cover both during implementation. Confirm test placement and existing helpers in the craft pass. No new storage format, additional permission or service is needed for the observed case.
