# Keep the crew moving after a setback

## The moment that matters

A worker finishes in the cloud. The previous batch has already merged. The overseer tries to prepare the next batch while the worker’s completion is still on its way to the shared board. In the [reported run](research/2026-12-27-wave-1-recovery.md), the overseer ended its turn. The update appeared 56 seconds later. The same operation then succeeded after the person repeated the assignment.

The [brief](product-brief.md) puts that follow-up with the overseer. Someone asking for cloud implementation and review holds should hear about the work ready for review, or a specific decision they own. They should never have to remind the overseer to investigate.

## One request from start to review

> Finish the remaining work in the cloud and hold the PRs for review.

```text
Start or resume the named crew
    |
    +-- Existing release request? Follow its recorded next step.
    +-- Previous shared PR merged with work left? Check the old groups first.
    +-- Otherwise use ordinary scheduling.
            |
       A step cannot proceed
            |
            +-- Waiting for an update --> keep supervising --> check fresh evidence
            +-- Uncertain result ------> find the original attempt and verify it
            +-- Correctable problem ---> repair within scope and check again
            +-- Decision required -----> hold affected work and ask once
            +-- Ownership lost --------> leave the work to the current owner
```

On success, keep the original assignments, deliver completed work once and schedule what is eligible. Use the existing review policy. A request to hold PRs grants neither a merge nor a deployment. A batch that needs a new release decision follows the usual approval rules.

## What the person hears

These are examples for a material delay or a change of state. Ordinary checks stay quiet. Keep task identifiers, internal commands and repeated reminders out of the conversation unless they help explain a problem.

| Situation | Example update | What happens next |
| --- | --- | --- |
| Completion saved here | “The lead change is safe. I’m waiting for the shared plan to catch up and continuing the other work.” | Check the affected result and resume on confirmation. |
| Reply lost | “I’m checking whether the new branch was created.” | Inspect the original destination. Reuse the confirmed result. |
| Progress restored | “The next batch is ready for handoff. The original review groups are intact.” | Reconcile the worker and run the normal scheduling pass. |
| A person is needed | “The provider requires account approval. I checked the original session and it’s still waiting. Please approve access there. The other workers are continuing.” | Include the verified session link when available. Leave that assignment in place. |
| A review hold applies | “The PR passed its checks and is ready for your review.” | Keep it open. Continue work that does not depend on its merge. |

A pause prevents new starts and publication. Collect permitted results while paused. A stopped phase stays stopped. A superseded overseer ends its own supervision immediately.

## Decisions

| Decision | Choice | Alternative considered | Reason |
| --- | --- | --- | --- |
| Who follows up | The current overseer uses the existing wait and scheduling cycle. | Let the background coordinator publish the next branch. | The coordinator already handles routine work. Publication belongs to the current owner. |
| What a hold means | Name the cause, the affected work and the next supported action. | Tell the agent to retry every refusal. | An unconfirmed send, a missing approval and an ordinary delay need different actions. |
| When to regroup | Check the previous shared delivery first. | Rename every group associated with a merged PR. | The planner replay kept all 12 original groups. A group label alone cannot establish which tasks shipped. |
| How much to pause | Hold work whose evidence or permission is missing. | Pause the crew after one repeated failure. | Other assignments can remain safe and useful. Existing dependency and publication checks still apply. |
| How to recover after interruption | Reconstruct the need from the plan, original attempt and worker evidence. | Add another queue of commands to replay. | The board and worker may have changed in the meantime. Replaying a write can duplicate work. |

## Acceptance

Give a fresh overseer the single request above. In one case delay publication past the first check. In another resume the crew before its next worker starts. The next handoff must use the right shared branch, keep existing groups and leave the PR held for review. Count extra user instructions, duplicate starts, unintended plan edits and unauthorized actions. Each count must be zero. See the [test scenarios](technical.md#verification).
