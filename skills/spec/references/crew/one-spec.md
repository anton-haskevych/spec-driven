# 7. One spec

`/spec oversee-crew <spec>` points this session at one spec: it plans the order, runs the spec's lanes (PR groups) side by side, gathers their work on the spec branch `feat/<spec>` and ships it as one final PR. Pointing it at the spec is the whole instruction. Several run at once, one per spec. Every [common rule](../../oversee-crew.md) holds, with these differences:

- **`--spec <spec>` goes on every crew command** except `crew launch` and `crew check`, which find the crew themselves. `crew tick <spec>` is short for `crew tick --spec <spec>`.
- **It works from the published plan.** `crew start --spec` puts a plan that is still in files on the board when the project has it on. Conflicting copies are kept and named.

### Start

1. Main checkout, as §1 step 1.
2. Reuse the supplied briefing or run `crew overseer --spec <spec>` once. A crew that is there already: [Taking over a crew](succession.md), then §6 when it is paused, else §3. Skip the rest of this list.
3. **Read the order**: `ready <spec> --order` prints `Order:` (batches that run side by side), `Longest:`, `Lanes:`, and when they apply `Ships alone?`, `No lane:`, `Same files:` and `Waiting:`, and what a crew would pick now. Then do *Dead ends* below, and look at the actual edits on shared paths.
4. **Plan the lanes yourself.** These are your calls, never questions. Each goes on one *Say if wrong* line in the start message.
   - Every open code phase needs a lane: give each `No lane:` phase one with `{ "setPhase": { "phase": "3", "fields": { "pr": "B" } } }`.
   - Fold a short lane into the longest chain when that saves a merge. Give `Same files:` pairs one lane.
   - A phase holding two jobs that could run side by side: split it.
   - Ship-alone groups: take the `Ships alone?` suggestions (code another phase needs deployed). Such a group is cut from main and PRs to main, may not need another group's phase, and is frozen once its branch exists.

   Before the crew starts, inspect with `crew direct --spec <spec> plan show <spec>`. Preview with `crew direct --spec <spec> plan revise <spec> --file <changes.json>`. Use the saved preview with `--apply` for an authorized correction. Afterwards never reorganize a running plan because of a prediction.
5. **One message**, ending `Starting.`, never `Go?`: nothing in a one-spec crew is open.
   ```
   Crew for <spec>: <workers> workers, <babysitters> babysitters (settings) · <n> of 6 slots busy.
   Order: <the Order: line>   (longest: <the Longest: chain>)
   Lanes: <the Lanes: line, after your regroups>
   Say if wrong: <each regroup, split and ship-alone pick>
   Ship mode: <mode> (spec | settings | default: holds for your review). Starting.
   ```
6. **Start**: `crew start --spec <spec> [--ship-alone <group,…>]`. It prints `Spec branch: feat/<spec> cut from <sha>`, then `Crew: started …`. A PR the spec already shipped from that branch is filed by itself. A `Dead end` refusal is yours: correct the plan or the ship-alone groups and start again. Any other `crew start:` refusal (an old `feat/<spec>*` branch, a worker of the board's crew on this spec) goes to *Needs you* as it is, and nothing is launched. Then §3.

### Dead ends

On resume or takeover, run the first normal tick before changing groups or clearing any dependency. A recorded release still goes first. If the tick names a merged PR and asks for `crew continue`, follow [continuation](#continue-a-named-run-after-its-integration-pr-merged) first. This also applies when the last box just closed or a cloud worker still has the lane.

A PR can wait for a check that itself waits for that PR to merge. Nobody can finish such a plan, however ready its first phase looks. Look for one before the start, after a takeover or resume, and when the tick asks. A short sound plan needs no change, no extra agent and no question.

1. **Read the open tasks, not just the edges.** For each check ask what has to exist before it can pass. Local Playwright or a sandbox that runs the branch stays in its phase. "Verify on production after the PR merges" can't.
2. **Unsure about one chain?** Give a fresh read-only agent the phases, their tasks and acceptance criteria. Ask what each check needs before it can pass. Don't suggest an answer.
3. **Repair it yourself in one revision.** Run `session register overseer <spec>` before preview. Read `crew direct --spec <spec> plan show <spec> --json`, preview `plan revise <spec> --file <changes.json>` the same way and apply the [saved preview](../plan-changes.md#revise-existing-work-together). Move the outstanding observation to a `work: check` follow-up waiting on merge or deployment. Redirect its consumers with their reasons. Preserve every other dependency, completed task, test and acceptance criterion. Hand off assigned phases first. Keep pending approvals with their gates in the permitted work kind. Never move an answered approval. In this example phase 4 needs the result of production check 3.2. Use the actual plan version and next available phase ID.
   ```json
   { "planVersion": 7, "changes": [
     { "addPhase": { "title": "Read the live page", "after": "3", "tasks": [], "edges": { "work": "check", "needsDeployed": ["3"] } } },
     { "moveTasks": { "fromPhase": "3", "toPhase": "3a", "tasks": ["3.2"] } },
     { "setPhase": { "phase": "4", "fields": { "needs": ["3a"], "why": { "3a": "The live response determines which fallback to build" } } } }
   ] }
   ```
4. **Look again.** Another phase id or lane alone fixes nothing when both still ship in one PR. If the groups are already frozen and no lane can ship first, report that obstacle. Never open an early PR to get around it. Only the user asks for one (*Ship what is finished*).

### Ship what is finished

When the user asks for a PR with the work finished so far, run `crew release --spec <spec>` at once, also while workers run. That one request is enough: never ask for it again, nor for a branch, a phase list or a command. Without the user's own request the final PR waits for the code in its group and all required inputs.

From then on no new phase of the spec starts. Running workers go on to their handoff, and a phase that is complete by then is included. Phases that ship alone and other specs go on. Every tick takes the release one step further and prints `Release of <spec> · …`:

| Line | Do |
|---|---|
| `Waiting for …` | Tell the user once what it waits for, and keep waiting, also with no worker |
| `phase … is finished first …` | Nothing. The shared branch already holds part of that phase, so only that one starts |
| `… → crew launch babysit <spec> default …` | Use the [named ship mode](#ship-mode-never-waits) on initial and retried launches, then §4 steps 4–5 for slots and launch, then run the printed line. Printed again, its worker ended without a result: read its last words and settle what it asked before you launch again |
| `… --review <id> …` | A reviewer asked for changes. Add one `--note` per comment and keep `--review`, so this review starts one worker only |
| `… ended without a push …` | The review's worker stopped without a fix. Read its last words. Still needed: `crew launch babysit <spec> default [hold] --review <id>` with the comments again. Only answered: it is the reviewer's turn |
| `… it was approved …` | Launch without `hold`. The approval counts for the commit it was given on, so after a later push the PR waits for a new one |
| `waits for you: …` | Settle what it names. For commits nobody recorded, read them, then `crew release --spec <spec> --attribute <commit or from..to> --by <phase or pr>`. A question for the user goes to *Needs you* |
| `… crew continue …` | Somebody replaced the branch before the merge. Read what it merged, then run the printed command. Nothing counts as shipped, and that work goes into the next release |
| `PR #<n> was closed without merging …` | Ask the user once: reopen it on GitHub, or carry on without it (`crew release --spec <spec> --stop`). The branch and its fixes stay, and the next release opens a new PR |
| `PR #<n> merged … The next branch is ready` | Report the merge and what started |

`--stop` also drops a request before a PR exists. It never closes a PR. The request is on the board, so a successor carries on with it, also on another computer. A paused crew keeps it and moves nothing. A merge grants no deployment, publication or approval.

### Continue a named run after its integration PR merged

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

### Ship mode never waits

For final, requested and ship-alone PRs read **Standing ship mode** from live `context status <spec>`. It resolves `ship:` (the upgraded board owns even a cleared field), then `pr.ship`. Only if unset use `hold-for-review` and babysit the final PR to green and hold it. Never ask it in *Needs you*, and never merge to main on a default. Only the person running the crew makes a spec merge itself, by saying so: `crew direct --spec <spec> ship <spec> auto`.

An approved current head gets a fresh launch without `hold`. Never lift a delivered hold. After a push check approval again.

### Ticks

`crew tick --spec <spec>` works this spec alone, one worker per lane. A phase that needs another lane's work waits until that work is on `feat/<spec>`. Its lines, beside §3's table:

| Line | Do |
|---|---|
| `PR group ready: <spec> <group> → the PR moment` | Only a ship-alone group prints it: §4, with this section's ship mode |
| `Dead end · …` | *Dead ends* above. Only the phases on that path wait |
| `Read before it starts: <spec> <phase>: <what changed> … --inspected <code>` | Read those tasks as *Dead ends* step 1 says. Sound: run the tick it names, which accepts exactly what was printed. Not sound: repair the plan. Only those phases wait, and no other tick accepts them |
| `Release check: <spec> <phase> can be verified now · <name> records it · …` | No worker runs it. The named person looks at the real release and records what they saw through their ordinary `/spec update <spec>`, with the printed `phase tick … --evidence`. Ask them once in *Needs you*. Nobody records a result they did not see, you neither |
| `… waits for the merge of … · PR #<n> merged, but it is not proven to hold <tasks>` | Check that work on the default branch, then follow the line |
| `PR moment: <spec> final PR` | `crew launch babysit <spec> default` (`hold` for hold-for-review). The babysitter opens the PR from its tree on `feat/<spec>`, merges main into it from then on, and in hold-for-review writes *How to review* one section per phase. Report its final line as §4 step 6. While a phase is open and nobody asked for a release, this launch starts nothing and names what is in the way |
| `<spec> held · <what>` | Report the missing delivery evidence or obligation and what clears it |
| `Finished: <spec> delivered, run ended` | Report the PR outcome (`#<n> merged` or `held for your review`), include any `Left:` list and stop. For a review after that, `/spec oversee-crew <spec>` starts a crew again, and §4 *After review* applies |

- **A release check blocks nothing it shouldn't.** The board records a merge, `phase deployed` a deployment on the release owner's word. Both end a wait, and the next tick starts what waited.
- **A plan change by another session** ends your wait, and a `spec-driven news:` line says who changed what. Read `ready <spec> --order` again before the next launch.
