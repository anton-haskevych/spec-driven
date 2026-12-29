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

A pause stops new starts and holds continuation and release by the overseer. Workers can finish handoff. Babysitters and questions remain subject to their original instructions. Keep ticking and report what finished and what stayed held. A stopped phase stays stopped. A superseded overseer stops immediately. Taking over never resumes a paused crew.

## Decisions

| Decision | Choice | Alternative considered | Reason |
| --- | --- | --- | --- |
| Who follows up | The current overseer uses the existing wait and scheduling cycle. | Let the background coordinator publish the next branch. | The coordinator already handles routine work. Publication belongs to the current owner. |
| What a hold means | Name the cause, the affected work and the next supported action. | Tell the agent to retry every refusal. | An unconfirmed send, a missing approval and an ordinary delay need different actions. |
| When to regroup | Check the previous shared delivery first. | Rename every group associated with a merged PR. | The planner replay kept all 12 original groups. A group label alone cannot establish which tasks shipped. |
| How much to pause | Hold work whose evidence or permission is missing. | Pause the crew after one repeated failure. | Other assignments can remain safe and useful. Existing dependency and publication checks still apply. |
| How to recover after interruption | Reconstruct the need from the plan, original attempt and worker evidence. | Add another queue of commands to replay. | The board and worker may have changed in the meantime. Replaying a write can duplicate work. |

## One review request

A reviewer finishes the council and the specialists. An independent task finishes during the correction. Preserve its evidence, the findings and the agreed wording. Report success once publication is confirmed. If a second writer changes the same cancellation deadline, explain the two values and preserve both inputs. Ask only when the person must choose. Do not send the review through enrollment again when the protected revision already has a joined plan.

If the acceptance reply disappears, show “I’m checking whether the correction landed.” A later user or session must see the real outcome, including a correction already followed by somebody else's change. A confirmed save can still have a pending local checkout update. Distinguish those outcomes.

## Five workers on two specs

Three workers push to A and two to B. B1 and B2 are independently eligible. A later phase B3 needs the API delivered by A1. Give every push a stable identity, including intermediate commits. Collect the progress of all five before waiting on slow integration.

| Event | What the overseer does |
| --- | --- |
| A1 reports its last task | Show progress. Check the actual merge and the checkout required by B3. A task tick alone cannot supply code. |
| A1 waits for review | Preserve the hold. Let A2, A3, B1 and B2 continue wherever their destinations are independent. |
| A1 gets a new push after approval, then the crew changes hands | “The PR changed after approval. It’s open for review again. The other four workers are continuing in the cloud.” Link the PR, keep B3 waiting for the merge and check approval against the new head. Never lift an existing hold. |
| Two updates target the same branch | Order those writes. Verify the integrated head before giving credit. Respect real conflicts. |
| A1 is merged, but B3 has an older checkout | Bring in the required result before dispatch. Recheck eligibility and ownership. A production consumer also needs the relevant deployment proof. |
| A response disappears just before takeover | The successor verifies the original attempt and settles remaining work. The previous owner can no longer act. |

The same model must work for ordinary local workers, two separate crews and a single crew responsible for multiple specs. A person choosing a provider, approving a limited action or asking to hold a PR keeps that choice throughout.

## Acceptance

Give a fresh overseer the single request above. In one case delay publication past the first check. In another resume the crew before its next worker starts. The next handoff must use the right shared branch, keep existing groups and leave the PR held for review. Count extra user instructions, duplicate starts, unintended plan edits and unauthorized actions. Each count must be zero. See the [test scenarios](technical.md#verification).

For the added cases, replay an unrelated completion, a lost reply followed by another revision and five simultaneous finishes. Confirm the resulting task evidence, review files, branch ancestry, worker ownership and dependent start. Deliberately change a relevant input and require a scoped stop. Keep these checks with each feature. See [architecture](architecture.md).
