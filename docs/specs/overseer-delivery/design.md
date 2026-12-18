# How the overseer should work

## Start with the calendar

Anton asked for the competition directory overseer to start while Claude Code continues other work. The [brief](product-brief.md) prioritizes getting reviewed ballroom dates to visitors. Inventory must be able to proceed independently of hosting. Replanning shipped separately in 2.94.0.

The directory had passed review. The real launch stopped before it read that plan. An unrelated saved page was enough to break the first lookup. Fixing that alone would have allowed a run to start with no workers. See [the five startup cases](research/2026-12-16-wave-3-compatibility.md#verified-through-the-installed-entry).

```text
Oversee competition-directory-enrichment
  → Confirm who owns this run
  → Choose eligible work and check current capacity
  → Reserve one target and slot together
  → Send the assignment once
  → Confirm the worker picked it up and claimed its work
```

The same request works on both hosts. Keep existing reports. Typical messages when an explanation is needed:

| Situation | What Anton should hear |
|---|---|
| Calendar work starts | “A worker has taken the calendar inventory. Hosting can proceed alongside it.” |
| Another agent owns the work | “The calendar inventory is already assigned. I’ll leave that worker in place.” |
| Sent | “The inventory assignment was sent. I’m waiting for the worker to claim it.” |
| Full machine | “All six slots are accounted for. One assignment is still unconfirmed.” |
| Capacity genuinely unknown | “I can’t read the current worker list. I kept existing assignments and started no new work.” |
| Unclear dispatch result | “The assignment may already have arrived. I’ll check that worker before retrying this assignment.” |

Do not claim success from a run file, a predicted choice or a sent message. Actual work and permissions stay with the existing host workflow.

## Starting and monitoring parallel work

Anton approved [Phase 4](phases/phase-4-parallel-worker-startup.md) on December 17, 2026. His priority was “I would prioritize reliability over speed.” Keep the same request on both hosts. The worker gets the brief once, reads the required material, runs the project's startup checks in order and claims its own phase. It can start the inventory query while the overseer prepares hosting. Neither the worker nor Anton should have to diagnose an unrelated lock or reconstruct a truncated brief.

| What happens | What the overseer does |
|---|---|
| Inventory receives the assignment | Show “Inventory sent, awaiting claim.” Report pickup only after matching the claim to that worker. |
| Inventory records progress while hosting runs tests | Update the observed task count quietly. Keep waiting unless an action becomes possible. |
| A question opens or an approval arrives while the worker still says “working” | Recheck the question and its target. Surface the decision once to the right person or resume through the existing rules. |
| A worker stops before claiming | Verify the original attempt and its checkout. If safe, retire it and schedule one replacement. Otherwise report the uncertainty and keep the slot. |
| A poll fails or the final task is only local | Explain what could not be confirmed. Keep affected work open and allow independent work to continue. |

Polling is the delivery mechanism. Event subscriptions are [deferred](phases/phase-4f-wake-the-wait-early-on-relevant-changes.md). A quiet test run can be healthy, and a stopped worker can still owe a handoff. See the [monitoring decision](ledger/decision-verified-crew-progress.md).

## Simplification is part of acceptance

Anton wants “no need for intervention” in the normal case. Keep the existing request, fresh worker per chunk, independent reviews and project checks. Every routine decision with an answer in the system belongs in the plugin. Delete redundant instructions and checks where the remaining mechanism covers the failure. A rare exception should cost attention only when it happens.

| Situation | Expected experience |
|---|---|
| A verified inventory attempt ends before claiming | “Inventory never started. I confirmed the checkout is untouched and assigned it once to a new worker.” No missing-handoff request. |
| Anton changes direction while hosting runs | The same worker follows the correction. The original assignment remains valid. Approval gates still require their own evidence. |
| Hosting hands off after four of seven tasks | A fresh worker continues the remaining caller work from the published checkpoint. The completed rehearsal stays complete. Production stays gated. The old chat may remain in history. |
| A worker stops mid-edit | Keep its branch, local files and last good progress. Resume only where the next writer can be established safely. Name the specific uncertainty if it cannot. |
| An unrelated worker needs attention | Continue independent tasks. Report a real decision once. No repeated prompt for the same hold. |

The overseer normally waits and ticks. It never has to choose among lock repair, log editing, transcript inspection and archival. Internally the tick can repair its own interrupted bookkeeping from the original assignment, preserve the history and retry through normal scheduling. It cannot erase someone else's ownership. Keep the established approval and PR operations for their actual decisions.

## A worker's first useful read

For inventory, the opening should make the job immediately obvious. Count every organizer once, retain protected and missing-source rows, write evidence outside Git, verify hashes on resume and reconcile the report. The collector cannot publish listings. Include the actual tasks, applicable startup gate, shared CI rule with hosting, relevant operator contract and any prior handoff. A future AWS cutover and staff clock-in advice can stay out of this worker's first read.

Keep complete sources accessible. If all of a large document matters, supply all of it in recoverable parts from the same result. A short first message that forces the agent to rebuild the plan fails this goal. See the [original and proposed openings](research/phase-4/2026-12-17-worker-brief-and-recovery.md#what-inventory-needed).

## Change what comes first

“Get the ballroom dates up first. Work on hosting alongside that if someone is free.”

During discussion, explain trade-offs without changing the plan. When asked to apply the change, read the current plan once, check affected work and apply the revision together. If the proposed move would make dates depend on the AI collector, explain that consequence and keep the first release independent. Ask only when resolving the issue changes the requested outcome or authority.

A useful answer is “With one worker, start the calendar inventory. With two, start hosting as well. Publishing still needs approval.” The next agent must reach the same conclusion without a pasted reminder.

## Check the proposed plan

```text
Current plan or proposed revision
  → Apply the actual crew rules without side effects
  → Show the first choices and any later dead end
  → Explain the smallest correction and recheck the changed plan
```

For example, “Inventory can start. The first publication would wait forever because the change it needs goes live only after publication is marked done.” Point to the actual steps. A project owner's pending approval can be a normal wait. An unassigned task that the crew always skips needs an explicit owner or a change to the plan.

## Decisions

| Question | Choice | Alternative considered and cost |
|---|---|---|
| Which files count? | Open the records needed for the operation. | Validating every folder entry makes unrelated notes a startup condition. A list of known exceptions repeats the problem. |
| Who occupies a slot? | Count current execution jobs and outstanding reservations, including uncertain sends. Preserve historical entries for ownership. | Requiring a current job for every historical row blocks ordinary use. Counting only visible processes misses blocked work. |
| Why keep reservations? | Hold the target and slot before sending. | The older roster-only check let two overseers take the sixth slot at once. |
| How should a person express priority? | Ordinary language, with ties and a preferred order saved by the agent. | Turning preferences into prerequisites prevents useful parallel work. Separate priority systems for every grouping add maintenance. |
| How should agents revise a plan? | One readable request over existing edits, with a compact preview and checked save. | Individual writes expose intermediate plans. Recreating the plan loses identities and evidence. |
| How should agents judge readiness? | Use the same decisions as the real crew and inspect the few conflicts that need judgment. | A second scheduler drifts. A larger prompt alone missed the original failure. |

## Limits

No new user command, automatic mid-run reorganization, post-merge verification system, deployment coordination or approval policy. Keep normal humans-in-the-loop decisions. This plugin work does not authorize starting the CRM implementation, spending money or publishing calendar data. [Overseers never stall](../overseers-never-stall/product-brief.md) owns machine fairness, arming an absent wait, crews with no jobs and surviving controller exit.
