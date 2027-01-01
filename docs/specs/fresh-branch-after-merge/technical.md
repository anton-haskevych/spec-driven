# Fresh Branch After Merge — Technical

Paths are under `skills/spec/tools/`. Ground truth: [wave 1](research/2026-12-31-wave-1-who-picks-the-branch.md), [wave 2](research/2026-12-31-wave-2-restart-the-same-branch.md), [craft](research/2026-12-31-craft-restart-a-merged-branch.md). Where this file differs from them, this file is newer.

## 1. The merge a branch may lack

`pullOf` in `publish/branch-rules.ts` changes its rule and stays the only one. It answers with the PR that decides about this branch, or with nothing. Every reader gets its number and its state from this one answer, so a message can't name another PR than the decision did.

- From the PRs of this branch name, without forks.
- The open one, if there is one.
- Else the newest merged one whose base is the default branch, when the branch lacks its merge. A newer closed one doesn't hide it.
- Else the closed one, when it is newer than every merged one. Only closing a session says something about it, as today.
- Else nothing. That is a branch without a PR, or one that has its merge.

It stays pure: "contains this commit" comes in as a function.

It needs number, state, draft, head, merge commit, base and fork. The `pulls` table has no column for the last three, and older versions share it, so the table stays. The stored `answer` has them. `storedLists` leaves out rows without an `answer`, so one new reader in `pr/seen-pulls.ts`, `pullsOfBranch`, gives the PRs of one branch: the columns, and the last three when `answer` has them. It leaves the head out until the restart needs it. All readers and placement use it.

"Contains" is `merge-base --is-ancestor <merge commit> <tip>`, asked only once the merge is in this clone, because a partial clone would fetch it. `contains` stands in `crew/read-landed-work.ts:45` and moves to `core/`, because `core/`, `trees/` and `sync/` may not lean on a crew module. `containment` in `plan/merge-proof.ts:97` is the same question and uses it. The rule gets a yes or no, and only a proven "yes" clears the merged PR. A merge commit that isn't in the clone, a tip that can't be read and a failed command all count as lacking. Otherwise "no PR" would mean "send". A default branch that nobody knows yet matches every base, for the same reason.

A merged PR without a stored `answer`, or without a merge commit in it, counts as lacking: today's warning stays, and no restart. On 2026-12-31 no row of three projects was like that.

## 2. The readers

| Reader | Has Git today |
|---|---|
| `commands/claim-branch.ts` `aboutTheBranch` | Yes |
| `sync/why-commits-wait.ts`, from `sync/send-work.ts` | No. The folder's ports have it |
| The same, from `close/origin-seen.ts` `leavesByItself` | Yes |
| `commands/crew/in-its-name.ts` `closedBranch` | Through `phaseBranchOf` and its callers |
| `close/origin-seen.ts` `prOf`, a copy of the old rule | Yes |
| `context/pick-up.ts:89` `documentsOf`, which skips a branch whose PR document says merged | Yes. Its tip is the one on origin |

The first four change together, `prOf` with closing in phase 3 and `documentsOf` with the restart in phase 2. All but `documentsOf` get the PR from §1, so they say "merged" only when the branch lacks the merge. `documentsOf` keeps the board's PR document and asks whether origin's tip has its `mergedSha`, because a new computer may never have seen an old PR. `whyCommitsStay` keeps its rule and its inputs. With the claim alone a session would start and its commits would wait. `tests/simulator/cloud-ports.ts:60` asks `whyCommitsStay` too.

**The question is about the commit that would be sent, not about a place.** `closed()` of a `PhaseBranch` takes that commit: `push` has it (`crew/land-cloud.ts:78`), or it is the folder's HEAD. With origin's tip a cloud start would stay stuck: the restart isn't on origin yet, so the push that brings it would be refused.

**Before a cloud start** `blockedThere` (`commands/crew/cloud-objection.ts:33`) asks too. A launch and a move ask before a folder is placed. There a merged PR is no objection when the branch can restart (§3). A refill asks after placing and before the claim (`crew/actions/launch-cloud.ts:34`), so it asks about the HEAD of that folder. A branch that couldn't restart is refused there, with the reason of the placement, and no claim has to go back.

## 3. The restart

In `placeTree` (`trees/place.ts`), in a new file `trees/restart-merged.ts`, for a branch that can restart. That is one rule, and the texts that advise to place again ask it too:

- The branch is the one that the layout gives this phase. `findTree` can also hand out a folder on another branch, because work was ticked there.
- Its base is the default branch, and it isn't `layout.finalPr.head`, also when a phase without a group is placed there.
- Its group isn't in a delivery gap (`plan/previous-delivery.ts:42`), and it isn't the shared branch that was merged. A group that ships alone is never in that gap and restarts. Recording the shared PR's merge ends spec-branch mode (`plan/pr-sync.ts:182`), and until `crew continue` ran the layout shows no shared branch any more.

Where it can't restart, no text says "place the phase again". It says that the crew goes on with the next branch.

1. §1 names the merged PR for the folder's HEAD. Its head and its merge come from the same answer of GitHub: with another head the merge below is clean and loses a file. None: everything goes on as today. This question costs no network.
2. Fetch main next to the branch itself, with the existing `fetchPublished`, and the PR's head when the clone lacks it. Both before the occupants are read again (`place.ts:121`), because somebody can start to work during a fetch. Every other placement stays as fast as today.
3. Main has to contain the merge commit, as `crew continue` checks before it uses the join (`commands/crew/continue.ts:135`). Otherwise stop here and say why. Without this each placement would add commits and the warning would stay.
4. `bringForward`. Go on only from `current` or `moved`, like `followBase` does (`place.ts:127`), and ask §1 again: origin can have the restart already. A restart beside commits that only origin has couldn't be pushed.
5. The join `J`: main's files, with main and the PR's head as parents. Main itself when main has the head.
6. Merge `J` into the tip `H` with `mergeTree`. A conflict: say so, change nothing. Else a commit with that tree and the parents `H`, then `J`.
7. Move there through `advance` (`trees/freshness.ts:46`), like the other two moves. It asks again which branch is open and asks `stay`, and the port adds the writer refusal.

Steps 1 and 2 are one function and steps 3 to 7 another, because the occupants are read between them. A branch without a folder goes through the same two, after `addTree`. `placeTree` only says the order.

**Two commits that exist already.** `joinRelease` (`crew/join-release.ts`) makes step 5, and `mergeSource` (`crew/prepare-cloud-branch.ts:82`) makes step 6, also with the lane first. `publish/sync-main.ts:103-118` has both once more (`bridgeCommit`, `mergeCommit`). None is about crews. One of each goes to `core/`. It takes commits and a message, and all callers use it. Whether the head is here, and fetching it, stays with the caller, so `core/` keeps off the network and knows nothing of `plan/`.

Why `H` comes first: `ownCommits` counts a worker's commits along first parents (`crew/finished-work.ts:12`). With main first it would count main's commits as the worker's.

**`stay` for the session's own claim.** `reasonToStay` keeps a folder still when the caller holds the phase. On a branch that lacks the merge this would repeat the loop, so there a session that holds the phase and places it again gets both `bringForward` and the restart.

A crew's worker counts as assigned in every `trees place` of its run, also long after its claim (`commands/crew/arriving-worker.ts:46`, `dispatch.ts:140`). Only until it claimed does its pickup compare the folder with the launch. So the request also gets `Assignment.hasClaimed`, and a worker that has claimed is treated like any session with its own claim. `startingWorker` answers for the whole run too, and is waived for the caller's own row. `reasonToStay` answers with a kind and its text, and only the kind "own claim" is waived.

**No folder.** `addTree` reuses or takes over the branch as today. Then the same step runs in the new folder, the way `addOwnTree` calls `followBase`.

**The line.** `Freshness` gets two kinds: `restarted`, with the PR and the number of later commits, and `merge-missing`, left alone, with the PR, why, and the next step. `freshnessLine` becomes a `switch` without a `default`, because today an unknown kind prints nothing. `both` in `place.ts` gets a rule for them, and a new folder shows them too, which it doesn't do for "moved". `renderPlacement` and `freshnessLine` say what [design](design.md#what-a-session-sees) shows. The two that need action begin with `Not up to date:`, because a crew brief passes on only four starts (`launch/place-for-launch.ts:29`).

The restart isn't pushed here. The sender sends the branch once a turn of the session ended, and a tick pushes it too.

**Names.** "Restart" means this. `restartAt` and `mayRestart` (`core/fast-forward.ts:41`, `trees/freshness.ts:46`) are a reset for branches without work, so they become `resetTo` and `mayReset`.

## 4. New work in a merged group

The phase says what shipped. `merges` on a phase is the proof, the background writes it, and `shipment` (`plan/delivery-history.ts:35`) trusts it first. Two gaps make new work look shipped or shipped work look new.

**The proof takes late ticks.** A commit in the PR's head was carried, whenever somebody ticked it, so `mergeProofs` goes by the commit alone. A tick records HEAD, and after a restart that is the restart commit. So a commit that holds the PR's head and adds no code to it and main counts too (`addsNoCode`). Background and `pr open` fetch the head when it is missing (`plan/merge-proof.ts:120`), so every computer gets the same answer. `pr open` writes the proof before PR #2 takes over the document. When the merged head can't be read, or work it holds has no proof yet, it opens nothing. Otherwise #2 would get the credit.

**Without a proof, time decides.** When the merged document has no `delivery` and nobody passes evidence, a finished task without a proof is new work if both hold:

- It was ticked at or after the end of the PR.
- Its evidence names the document's own branch.

Everything ticked before the end is answered as today. No reader asks Git. `pr open` does: new is what HEAD has and neither the merged PR nor main. That also finds work that was ticked before the merge and sent after it, which the crew already calls "PR group ready". A commit that HEAD lacks was rebased away and keeps today's answer. Callers that pass evidence keep their strict answer: `crew continue`, completion and delivery also find a commit that was ticked in time and never reached the PR. With a `delivery` the membership decides, as today.

**The end** is the exact `mergedAt` of the PR's row in the hub, by its number (`mergeTimes` in `pr/seen-pulls.ts`). Without a row a tick counts as after once the document's day is over in every time zone, because that day is local and the tick is UTC. Time can still call a late tick new, so the background looks for the proof of such work in a finished spec too.

**One value for the readers.** PR documents and their ends travel together as `SpecPrs` (`plan/spec-prs.ts`), which `PlanSource.specPrs` builds, so no caller can forget the end. These take it: `phaseStage` with `cards/coverage.ts:14`, `plan/remaining.ts:15`, `plan/work-left.ts:14` and `board/joined-activity.ts:32`, then `close/scope.ts:76`, `commands/crew/standstill-line.ts:48`, `crew/read-landed-work.ts:121`, `crew/read-release-contents.ts:157`, `context/babysit-pack.ts:41`, `pr/actions/hold.ts:51`, `pr/actions/next-pr.ts:25` and `pr/actions/open.ts:118`. The last one writes the PR's title and body. The board lays its own documents over the stored ones (`board/load.ts:198`) and needs the same value.

`unprovenShipped` has the comparison with the end already. Both use one helper.

In `phaseCommits` (`crew/read-landed-work.ts`) a merged group counts as shipped unless `shipment` says "owed". New work there has to land first. Lanes keep their answer, because their document stays merged beside the next shared PR.

**Closing.** `prOf` in `close/origin-seen.ts:41` takes the answer of §1. A branch that has its merge then has no PR, and the existing "none" does the rest: open phases, everything shipped, or `pr-not-opened` when finished work waits for a PR. That question stays, as for any finished group. Work without code often sits on a branch without a group. Once that branch was merged and has no code of its own, closing asks nothing there. The merged head stays a fact of its own, because `excludedRefs` and `isFolderDone` need it (`close/gather.ts:56`, `:107`). Only silencing `code-after-merge` would make `close/verdict.ts:38` say that the new work is on main.

## 5. Measured

| What | Result | Source |
|---|---|---|
| Merged PR documents without `delivery` | 566 of 736 | One project's board, 2026-12-31 |
| Finished code phases that only the document calls shipped | 307 | Same |
| Of these, ticked after the merge day | 22. For 7 the PR's head was in the clone, and it lacks the commit for all 7. The other 15 couldn't be checked | Same |
| Merged PR documents with the exact end in the hub | 489 of 737 | The same board, later that day |
| Of these, finished phases that only the document calls shipped and that were ticked after the exact end | 3, all on the day of the merge. The PR's head has the commit of all 3, so they are late ticks | Same |
| Groups with open phases beside a merged PR, and of these with a finished phase that nothing can prove | 15 and 2 | Same |
| Finished phases without a proof that were ticked after the end, by time or day | 7, in 2 specs. Four of them name `on origin/main` | Same, with the hub's times |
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
