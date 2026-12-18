# How the overseer should work

## Start with the calendar

Anton asked for the competition directory overseer to start while Claude Code continues other work. His [brief](product-brief.md) makes this the first release. Replanning and readiness can ship together later.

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

Polling must work alone. Notifications can bring a check forward. The same evidence governs every decision. A quiet test run can be healthy, and a terminal worker can still owe a handoff. See the [monitoring decision](ledger/decision-verified-crew-progress.md).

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
