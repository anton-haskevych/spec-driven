# Fresh Branch After Merge — Technical

Paths are under `skills/spec/tools/`. Ground truth: [wave 1](research/2026-12-31-wave-1-who-picks-the-branch.md), [wave 2](research/2026-12-31-wave-2-restart-the-same-branch.md), [craft](research/2026-12-31-craft-restart-a-merged-branch.md). Where this file differs from them, this file is newer.

## 1. The merge a branch may lack

`publish/branch-rules.ts` gets a pure function beside `pullOf`. It answers with the PR whose merge the branch has to contain, or with nothing.

- From the PRs of this branch name, without forks.
- Nothing when one of them is open.
- Else the newest merged one whose base is the default branch. A newer closed one doesn't hide it.

It needs number, head, merge commit, base and fork. The `pulls` table has no column for the last three, and older versions share it, so the table stays. The stored `answer` has them: `storedLists` with `toPrRows` gives `PrRow`. Placement already holds these lists in `readShared(git).pulls` (`trees/place-system.ts:92`).

"Contains" is `merge-base --is-ancestor <merge commit> <tip>`. A commit that isn't in the clone counts as not contained.

## 2. The readers

| Reader | Has Git today |
|---|---|
| `commands/claim-branch.ts` `aboutTheBranch` | Yes |
| `sync/why-commits-wait.ts`, from `sync/send-work.ts` | No. The folder's ports have it |
| The same, from `close/origin-seen.ts` `leavesByItself` | Yes |
| `commands/crew/in-its-name.ts` `closedBranch` | Through `phaseBranchOf` and its callers |

All four get the PR from §1 and say "merged" only when the branch lacks the merge. `whyCommitsStay` stays pure: the answer comes in as a fact. They change together. With the claim alone a session would start and its commits would wait.

For a cloud worker the tip is the one on origin, not a local folder.

## 3. The restart

After `bringForward` in `placeTree` (`trees/place.ts`), for a place whose base is the default branch. Not for `layout.finalPr.head`, also when a phase without a group is placed there.

1. §1 names the merged PR. None, or its merge is in the folder's branch: done. This question costs no network.
2. Fetch main with the existing `fetchPublished`. Only now, so every other placement stays as fast as today.
3. `joinRelease` (`crew/join-release.ts`) gives the join `J`: main's files, with main and the PR's head as parents. It fetches the head from `refs/pull/<n>/head` when the clone lacks it. It answers with main itself when main has the head.
4. `mergeTree(git, H, J)` with the branch's tip `H`. A conflict: say so, change nothing.
5. A commit with that tree and the parents `H`, then `J`.
6. `fastForward` to it, after asking `stay`.

Why `H` comes first: `ownCommits` counts a worker's commits along first parents (`crew/finished-work.ts:12`). With main first it would count main's commits as the worker's.

**`stay` for the session's own claim.** `reasonToStay` keeps a folder still when the caller holds the phase. For the restart that would repeat the loop, so a session that holds the phase and places it again gets the restart. An assigned worker without a claim stays still, because its pickup compares the folder with the launch.

**No folder.** `addTree` reuses or takes over the branch as today. Then the same step runs in the new folder, the way `addOwnTree` calls `followBase`.

**The line.** `renderPlacement` and `freshnessLine` say what [design](design.md#what-a-session-sees) shows. The two that need action begin with `Not up to date:`, because a crew brief passes on only four starts (`launch/place-for-launch.ts:29`).

The join isn't pushed here. The sender sends the branch with the session's next commits, and a tick pushes it too.

## 4. New work in a merged group

`shipment` (`plan/delivery-history.ts:35`) answers "shipped" when the merged document has no `delivery` and nobody passes evidence. New answers, in that one place:

- **Without evidence** (board, status, cards): a finished task is owed when its tick is from a later day than `mergedAt` and its evidence names the document's own branch. No day on either side: as today.
- **`pr open` and `nextPrProblem`**: owed when the tick is at or after the PR's exact end and the commit isn't in the PR's head. They already hold both.

`crew/read-landed-work.ts:119` calls every phase of a merged group shipped before it asks `phaseShipped`. New work there has to land first.

`close/gather.ts` `prFact` reports code after a merge. When the branch contains the merge, that is ordinary unfinished or finished work of its group: no `code-after-merge`, and `pr-not-opened` once every phase of the group is done.

## 5. Measured

| What | Result | Source |
|---|---|---|
| Merged PR documents without `delivery` | 566 of 736 | One project's board, 2026-12-31 |
| Finished code phases that only the document calls shipped | 307 | Same |
| Of these, ticked after the merge day | 22. For 7 the PR's head was in the clone, and it lacks the commit for all 7. The other 15 couldn't be checked | Same |
| Git asked for each | 400 questions in 36 s, one process each, on a busy Mac | Same |
| Old phases that Git alone would call unmerged | At least 48, of the first 400 questions | Same |
| Branch kept on origin after a merge | Yes, for the five looked up | Same project |

Four of those 7 name `on origin/main` as their evidence, so the rule about the document's own branch leaves them as they are.

**Probes** in throwaway repositories, Git 2.54, squash merge with a later edit of the same line on main:

- Merging main into the old branch conflicts. Merging the join doesn't, and a later commit is kept.
- `merge-tree` with a real clash exits 1 and leaves the folder untouched.
- The result contains the merge, and the next PR lists only the later file. The join alone was pushed without force. The result with later commits wasn't pushed.
- An untracked file stays. An unsaved edit in a changed file makes Git refuse the move.

Not tried: the plugin's own code path, GitHub itself, a project's commit hooks.

## 6. Older versions

They go on saying "Don't commit here" on a restarted branch and hold its commits back until their session is restarted. Nothing stored changes, so they read everything as before. An old folder at the merged head can fast-forward to the restart.
