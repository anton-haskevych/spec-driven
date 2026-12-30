# Dead ends in a plan

The [rules for one spec](one-spec.md) and the [common crew rules](../../oversee-crew.md) hold here.

A PR can wait for a check that itself waits for that PR to merge. Nobody can finish such a plan, however ready its first phase looks. Look for one before the start, after a takeover or resume, and when the tick asks. A short sound plan needs no change, no extra agent and no question.

1. **Read the open tasks, not just the edges.** For each check ask what has to exist before it can pass. Local Playwright or a sandbox that runs the branch stays in its phase. "Verify on production after the PR merges" can't.
2. **Unsure about one chain?** Give a fresh read-only agent the phases, their tasks and acceptance criteria. Ask what each check needs before it can pass. Don't suggest an answer.
3. **Repair it yourself in one revision.** Run `session register overseer <spec>` before preview. Read `crew direct --spec <spec> plan show <spec> --json`, preview `plan revise <spec> --file <changes.json>` the same way and apply the [saved preview](../plan-changes.md#revise-existing-work-together). Move the outstanding observation to a `work: check` follow-up waiting on merge or deployment. Redirect its consumers with their reasons. Preserve every other dependency, completed task, test and acceptance criterion. A phase somebody works on can change too. Keep pending approvals with their gates in the permitted work kind. Never move an answered approval. In this example phase 4 needs the result of production check 3.2. Use the actual plan version and next available phase ID.
   ```json
   { "planVersion": 7, "changes": [
     { "addPhase": { "title": "Read the live page", "after": "3", "tasks": [], "edges": { "work": "check", "needsDeployed": ["3"] } } },
     { "moveTasks": { "fromPhase": "3", "toPhase": "3a", "tasks": ["3.2"] } },
     { "setPhase": { "phase": "4", "fields": { "needs": ["3a"], "why": { "3a": "The live response determines which fallback to build" } } } }
   ] }
   ```
4. **Look again.** Another phase id or lane alone fixes nothing when both still ship in one PR. If the groups are already frozen and no lane can ship first, report that obstacle. Never open an early PR to get around it. Only the user asks for one ([Ship what is finished](one-spec-release.md#ship-what-is-finished)).

## A changed plan

| Line | Do |
|---|---|
| `Read before it starts: <spec> <phase>: <what changed> … --inspected <code>` | Read those tasks as step 1 above says. Sound: run the tick it names, which accepts exactly what was printed. Not sound: repair the plan. Only those phases wait, and no other tick accepts them |
