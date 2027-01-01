# Phase 2: preflight of the restart (2026-12-31)

Paths are under `skills/spec/tools/`.

## Findings that change the plan
1. **The reason of a placement gets lost before a refill refuses** (`crew-board.ts:240`, `cloud-steps.ts:99`). The same check is needed for a launch and a move, which place later. `cloudSteps.objection` runs for all three after the folder and before the claim. It asks `closed("HEAD")` there. `blockedThere` only says whether the branch can restart.
2. **A babysitter's claim is no phase** (`trees/place.ts:170`, `pr-A`). It follows one PR. Its folder doesn't restart, and its text gives no advice.
3. **A found folder on another branch is no crew case.** "The crew goes on" would be wrong there. Three answers after a merge: starts again, the crew goes on, the work goes on at another branch.
4. **Pick-up can't rely on the hub's PR list alone** (`context/pick-up.ts:89`). A new computer may never have seen an old PR, and then the old branch's documents come back. The document's `mergedSha` with `provenIn(origin's tip)` is enough, and no hub is opened. Technical §2 named §1's answer for this reader.
5. **`stay` answers a text** (`trees/place.ts:152`). The line needs the next step, so it needs the kind.

## Design against the house rules
- `trees/restart-merged.ts` holds the two steps (before the occupants are read, and the move). `place.ts` only says the order. Network stays in `fetchPublished` and `plan/merge-proof.ts`.
- The rule "can this branch start again" is pure over layout, place and branch, in `pr/after-merge.ts`, with one reader that adds `previousDelivery`. Placement, claim, sending and cloud ask it. The sentences stand beside `whyCommitsStay`.
- `core/two-histories.ts` gets both commits. `crew/join-release.ts` goes, because the fetch is the caller's.
- `Freshness` gets `restarted` and `merged`. Every reader of it becomes a `switch`.

## Guards
- The `trees/` counts in `lint/exceptions.json` see calls by name only. A head fetched through `gitMergeEvidence` isn't counted there, which is what the spec wants.
- The simulator can't see work that stays behind: `workLeft` skips every branch with a PR (`folders.ts:195`), and `contains` is always false (`:81`).

## Amendments
1. Ports: `missingMerge(folder, main)`, `fetchShipped(pull, main)`, `startAgain(folder, restart, stay)`. Each has one caller.
2. `startAgain` asks `missingMerge` again after `bringForward`, checks main has the merge, asks `stay`, builds the join and the merge, then calls `advance`.
3. Own claim, and an assigned worker that claimed, are waived only while the merge is missing. Assigned and not claimed stays, and the line says to claim first.
4. A merged PR whose merge or head this computer doesn't know: no restart, and the line says so.
5. With a merged PR the restart replaces `followBase`, because its result has main.
6. A branch without a folder goes the same way after `addTree`, unless that already said that commits are missing.
7. `FolderPorts` gets the answer after a merge, asked only when the PR is merged.
8. First test as in the recon. Then the clash, unsaved edits, and the branch gone on origin. All else in the fast table.
9. Simulator: a merged PR puts a merge on main, a restart brings it into the folder, a second PR opens when origin's branch has it. `workLeft` skips only a branch whose PR takes no commits now.

## Defaults applied
Babysitters don't restart a folder · pick-up goes by the PR document · the refusal of a cloud start comes from the cloud steps.

## Forks for you
None.
