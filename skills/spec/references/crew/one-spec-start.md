# 7. One spec: start

The [rules for one spec](one-spec.md) and the [common crew rules](../../oversee-crew.md) hold here.

## Start

1. Main checkout, as §1 step 1.
2. Reuse the supplied briefing or run `crew overseer --spec <spec>` once. A crew that is there already: [Taking over a crew](succession.md), then §6 when it is paused, else §3. Skip the rest of this list.
3. **Read the order**: `ready <spec> --order` prints `Order:` (batches that run side by side), `Longest:`, `Lanes:`, and when they apply `Ships alone?`, `No lane:`, `Same files:` and `Waiting:`, and what a crew would pick now. Look for a check that waits for the PR it stands in: such a plan can't finish. When you see one, or `ready` reports a cycle, repair it as [Dead ends](dead-ends.md) says before you start. Then look at the actual edits on shared paths.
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
