# 7. One spec: releases

The [rules for one spec](one-spec.md) and the [common crew rules](../../oversee-crew.md) hold here.

## Ship what is finished

When the user asks for a PR with the work finished so far, run `crew release --spec <spec>` at once, also while workers run. That one request is enough: never ask for it again, nor for a branch, a phase list or a command. Without the user's own request the final PR waits for the code in its group and all required inputs.

From then on no new code phase of the spec starts. Setup and checks go on. Running workers go on to their handoff, and a phase that is complete by then is included. Phases that ship alone and other specs go on. Every tick takes the release one step further and prints `Release of <spec> · …`:

| Line | Do |
|---|---|
| `Waiting for …` | Tell the user once what it waits for, and keep waiting, also with no worker |
| `phase … is finished first …` | Nothing. The shared branch already holds part of that phase, so only that one starts |
| `… → crew launch babysit <spec> default …` | Use the [named ship mode](one-spec.md#ship-mode-never-waits) on initial and retried launches, then §4 steps 4–5 for slots and launch, then run the printed line. Printed again, its worker ended without a result: read its last words and settle what it asked before you launch again |
| `… --review <id> …` | A reviewer asked for changes. Add one `--note` per comment and keep `--review`, so this review starts one worker only |
| `… ended without a push …` | The review's worker stopped without a fix. Read its last words. Still needed: `crew launch babysit <spec> default [hold] --review <id>` with the comments again. Only answered: it is the reviewer's turn |
| `… it was approved …` | Launch without `hold`. The approval counts for the commit it was given on, so after a later push the PR waits for a new one |
| `waits for you: …` | Settle what it names. For commits nobody recorded, read them, then `crew release --spec <spec> --attribute <commit or from..to> --by <phase or pr>`. For a merge that threw a change away, compare it with both parents first: the same command says that nothing is lost. When something is, have a worker bring it back instead. A question for the user goes to *Needs you* |
| `… crew continue …` | Somebody replaced the branch before the merge. Read what it merged, then run the printed command. Nothing counts as shipped, and that work goes into the next release |
| `PR #<n> was closed without merging …` | Ask the user once: reopen it on GitHub, or carry on without it (`crew release --spec <spec> --stop`). The branch and its fixes stay, and the next release opens a new PR |
| `PR #<n> merged … The next branch is ready` | Report the merge and what started |

`--stop` also drops a request before a PR exists. It never closes a PR. The request is on the board, so a successor carries on with it, also on another computer. A paused crew keeps it and moves nothing. A merge grants no deployment, publication or approval.

## Continue a named run after its integration PR merged

The first notice about a missing shared branch calls for a check. Keep the workers, review policy, groups and dependencies. Leave the affected starts and handoffs on hold while independent work continues. If the previous layout is uncertain, inspect its published history. Never infer a shared branch from an independent PR or let a lane ship alone because all its tasks are done.

When work remains after a merged integration PR, run `crew continue --spec <spec>` in the main checkout. It verifies the merge and publishes the new integration branch and board change together. Workers keep their assignments. Use [crew recovery](../../oversee-crew.md#crew-recovery) on both hosts.

| Result | Next action for the running owner |
|---|---|
| Waiting for a board change | Keep its number, task and expected commit from the worker. Service independent work with `crew tick --spec <spec>`. Use one short `crew wait --spec <spec> --timeout 20s` while pending. On every wake, including heartbeat, tick and revisit the outstanding `crew continue --spec <spec>` even without another notice. For a requested release the foreground tick already performs that check. |
| The same change stays pending or the board is unavailable | Inspect `record status`, the last error and the saved work. Respect sender backoff. Keep the short wait and tick cycle until the evidence changes or a concrete decision is needed. Never enqueue the completion again. |
| Publication unconfirmed | Check the original branch and board through continuation readback before launching. Keep the same lanes and claims. Never repeat a raw push, start or message. |
| The change disappeared or was rejected | Compare the published task and evidence with the assignment, retained commit, branch and displaced change in `record status`. Absence alone proves nothing. Hold conflicting work for reconciliation. No speculative tick, discard or regrouping. |
| Verified branch or nothing left | Confirm the published task and commit before credit. Resume normal handoff on the verified branch or finish the settled release. Tick again to read the refreshed board and resume the same handoff under the existing ship mode. |

While paused, supervise handoffs only. On takeover the previous owner stops. The new owner checks the live plan and outstanding work before continuing. Keep explicit stops and approval gates.

Running workers keep their assignments. Tell them the new branch, which their merge-back at handoff uses. After a squash it starts with a commit that has the default branch's content and knows the shipped commits, so old lanes merge without old conflicts. Those commits show in the next PR's commit list and not in its diff.

`Kept as they are:` names lanes with work of their own. Leave them: the next worker of each runs merge-back first. `Not in PR #N:` names commits pushed to the old branch after its merge. Read them, and have a worker bring them into a lane when they still matter. Then tick. The ship mode stays.

## Release checks

| Line | Do |
|---|---|
| `Release check: <spec> <phase> can be verified now. Next: …`, `… can start now. Next: …` | Run the printed launch once the release is the one to look at. Its worker looks and records what it saw. You record nothing. After a break it goes on by itself |
| `<spec> <phase> is ready after its release · …` | No worker does it. The line says who does |

**A release check blocks nothing it shouldn't.** The board records a merge, `phase deployed` a deployment on the release owner's word. Both end a wait. The next tick starts the code that waited, and names setup and checks that did.
