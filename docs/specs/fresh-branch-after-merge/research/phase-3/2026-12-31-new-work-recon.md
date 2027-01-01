# Phase 3 recon: new work in a merged group (2026-12-31)

Paths under `skills/spec/tools/`. Two explorers plus own reading.

## Seam

Required: finished work after the group's merge reads as built, `pr open` opens PR #2 for it alone, a late tick of carried work stays merged, closing says nothing about the old PR.

- `plan/delivery-history.ts:35` `shipment` decides for everybody. Without `delivery` and without evidence it answers "shipped" (:51) for every commit in a merged group. That is the bug.
- `mergeProofs` (:81) writes the proof. `closedBefore` (:95, :152) refuses late ticks. It is also the only `!unpushed` check on that path.
- The end is plumbed only for `closedBefore`: `merge-proof.ts:24,46,82`, `seen-prs.ts:65`, `pr-sync-send.ts:36`, `sync/settle-live.ts:65`, `commands/crew/continue.ts:140`.
- `pr open`: `open.ts:81-91` records the merge and its proof through `recordPr`, reads the plan again, then asks `nextPrProblem`. :118 picks what title and body list.
- `read-landed-work.ts:106` calls every phase of a merged group shipped before it asks `phaseShipped`.
- Closing: `origin-seen.ts:45` `prOf` takes the newest PR by name. `gather.ts:93` derives the merged head from it, which `excludedRefs` and `isFolderDone` need.

Stored documents reach a decision without evidence at: `close/scope.ts:76,92`, `open.ts:91,118`, `hold.ts:51`, `babysit-pack.ts:41`, `standstill-line.ts:48`, `completion.ts:60,81`, `read-landed-work.ts:107`, `read-release-contents.ts:157`, `cards/coverage.ts:14`, `work-left.ts:14`, `joined-activity.ts:32` (also from `claims/world.ts:129`). Board documents (`unrecordedPrs`) lie over them at `board/load.ts:198`, `lanes.ts:106`, `focus.ts:47`, `card-rows.ts:42`, `proposed-readiness.ts:40`. `continue.ts:115` asks without evidence, for a text only, after the lanes started over.

## Reuse

- The hub keeps GitHub's raw answer with `mergedAt` (`pr/seen-pulls.ts`). `RecordReadPort` (`record/read.ts:110`) holds Git and already opens the hub for `shared()`.
- `pullOf` (`publish/branch-rules.ts`), `pullsOfBranch`, `provenIn`, `afterMerge` from phases 1 and 2.
- `joined-activity.ts:20` has the regex that reads the branch of a tick.

## Tests

First test: `release-credit.test.ts`, on `Board`. PR #20 without membership merges at noon, lane B is ticked at 13:00 on the same day with its commit outside the head: stage "built". Fails today with "merged". Command: `bun test ./skills/spec/tools/tests/release-credit.test.ts`.

- `merge-proof.test.ts:74` and `:104` pin that late ticks get no credit. They contradict the decision and change.
- `Board` has lanes of a final PR only. A named group that ships alone needs `phaseShipped` on factories.
- No fast test reaches `phaseCommits`. `planSourceOf(viewOf(joinedDocs(…)))` plus `specLayout` is enough, without Git.
- `pr-merge.git.test.ts:209` opens #1 with a delivery. The new case takes it off the document.
- Only `pr-resolve.test.ts:112` builds a plan source by hand.
- Near the size cap: `board/load.ts` 243, `board/lanes.ts` 249.
