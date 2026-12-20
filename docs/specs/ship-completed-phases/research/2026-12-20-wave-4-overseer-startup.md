---
date: 2026-12-20
wave: 4
lens: implementation
slug: overseer-startup
brief: product-brief.md
---

# Overseer preparation, safe repair and compatibility

*Immutable research snapshot. Source revision a58fd4d7, plugin 2.97.20. Paths start at skills/spec/tools unless marked otherwise.*

## Verified

The approved brief gives this work to the overseer. The standard review keeps its existing panel. Two gap checks covered real entry points and shared record compatibility.

- `skills/spec/create.md:107–123`, `skills/spec/SKILL.md:403–405,592–595` and `skills/spec/review.md:317–321` currently forbid verification phases or tell reviewers to remove them. `doctor/task-phases.ts:7–28` warns by title. `ready/delivery.ts:49–57` and `crew/pick.ts:65–75` treat non-code work as outside ordinary automatic execution.
- In a replay with phase 11 and a local browser test plus a production check, a release prerequisite buried in task text produced no finding. Moving the check to 11a with a completion dependency made it ready too early. A deployment dependency in the same delivery correctly traced 11a → deploy 11 → final PR → 11a. A separate producer release turned that into a legitimate wait. `tests/ready-build-order.test.ts:196–210` covers this distinction.
- `ready/delivery.ts:14–77` is called by `commands/ready.ts:55–66` and `commands/crew/proposed-readiness.ts:45–71`. `commands/crew/overseer.ts:54–78` transfers an existing run or sets its layout. `commands/crew/tick.ts:116–157` reports changes and can schedule immediately. `plan/plan-diff.ts:19–31` misses wording and some edges. A displayed prediction alone cannot prevent a bad launch.
- `runtime/codex/ordinary-crew.ts:40–69` and `commands/crew/controller.ts:43–62` do not grant the overseer batch plan revision. `plan/revision/preview.ts:56–71,138–151` protects assignments, approvals and the active layout. `plan/revision/transfer.ts:24–40,146–170` moves unanswered task questions and refuses answered approvals. `plan/revision/save.ts:55–107` checks the original preview and handles an uncertain reply.

## Acceptance case, anonymized

On an existing run after a first release, the next tested candidate combined several lanes. Eleven phases still had 33 open tasks. Three phases mixed completed work and open tasks. Two had only documentation changes this round, already present on the default branch. Both had later protected publication work, including one pending decision. The third had a working inactive implementation with an open task spanning local work and proof that needs the merged release. Closing that phase in memory still left ten blockers. The proposed and tested Git diffs were byte-identical across 169 changed paths. The revisions differed in published documentation. This establishes comparison of the code contents, not CI or permission to publish.

Attempting to split either last outward approval in a copy of the plan failed with “Retire or retain the remaining approval”. The single split left a pending question on the old phase and omitted the new phase's approval kind. See `plan/ops/split.ts:17–49`, `plan/ops/change.ts:35–48` and `plan/read-plans.ts:60–74`. Do not use that path for this correction. Preserve untouched work after the gate, the original decision, dependent waits and earlier independent releases.

## Reuse

Use the existing release graph and ordinary protected revision, with an explicit owner for repairs. Retain the difference between real approval, completion, merge and deployment. Neither moving an approval nor changing its wording can authorize an action. A quick structural scan and the overseer's inspection of relevant text address different failures.

## Compatibility and remaining risks

`record/layout.ts:1–9` reserves the revision marker. `plan/kinds.ts:23–38,69–77` validates document kinds. `plan/pr-sync.ts:121–146` keeps unknown raw fields on replacement while `plan/ops/continue-branch.ts:27–41` archives decoded values. The older sync at 991fcfe0 also rewrote already-merged rows. Online board reads can write. Exercise old documents, older writers and reused names before enabling interim releases. No historical backfill or board-wide version change is justified by the replay alone.

The ownership, scheduling and evidence boundaries are located. Implementation must still prove mixed versions, recovery under races and ordinary host behavior. No deployment or external customer action is part of these findings.
