---
date: 2026-12-31
wave: 1
lens: implementation
slug: who-picks-the-branch
brief: product-brief.md
---

# Recon Wave 1 — who-picks-the-branch

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Paths are under `skills/spec/tools/`. Three explorers, then the code behind each line under *Verified* was opened.

## Verified
**The branch is a formula, and nothing about PRs goes into it**
- `specLayout` (`pr/groups.ts:75`) derives every group's branch from spec and group. Its only stored input is `specBranch`. It has about 30 callers.
- `placeOf` (`pr/phase-place.ts:20`) serves `trees/place.ts:174` and `board/tree-target.ts:27`. For a phase without its own place, `groupSpot` (`trees/place.ts:178`) builds the name again and drops the one from `placeOf`.
- Crew and cloud use `assignedPlace` (`pr/groups.ts:103`): `crew/verify-start.ts:71`, `commands/crew/start-check.ts:102`, `commands/crew/cloud-steps.ts:52`, `context/worker-startup.ts:58`. A branch that differs gives "the target phase or branch changed". This corrects the stub, which said one place decides.
- `pr open` works on the group's formula branch too (`pr/actions/open.ts:74`).

**A new name is expensive**
- `specOfBranch` (`trees/naming.ts:16-34`) reads `feat/x-2` as spec `x-2`.
- `findTree` (`trees/find.ts:37-43`) falls back to folders with a claim or activity, so it can hand out the old folder again.
- `takeRefusal` (`claims/rules.ts:79-82`) refuses a phase that is in progress in another folder. Only own places are exempt.
- Own places (`work/<spec>/<phase>`) mean "never ships" to close, prune and delivery (`pr/groups.ts:55`). They don't fit code.

**The same branch after a merge**
- Placement takes, in this order: a folder on the branch, the local branch, origin's branch (`trees/acquire.ts:39-45`). Only when all are gone it cuts a new one from main, under the same name.
- `bringForward` compares a folder with the branch's own published copy only (`trees/freshness.ts:30`). Only own places are compared with main (`trees/place.ts:127`).
- `pullOf` (`publish/branch-rules.ts:27`) matches by branch name. So the claim warning (`commands/claim-branch.ts:18`) and the stop on automatic sending (`publish/branch-rules.ts:20`) stay on, also when the branch starts at today's main.
- A second PR from a merged branch is allowed once HEAD contains the merge commit (`pr/actions/next-pr.ts:30`).

**The merge is known without GitHub**
- `loadPlaceWorld` already reads `readShared(git)` and the plans (`trees/place-system.ts:92-99`). `PlaceWorld` has no field for it.
- The recent list carries `mergeCommit`, `headRefOid`, base and fork (`pr/gh-lists.ts:9`). `SeenPull` keeps only part of that (`pr/seen-pulls.ts:72`).
- Board documents have `mergedSha` and `headRefOid` (`plan/docs/pr-doc.ts:16`).

**Probe: restarting the merged branch** (throwaway repository, squash merge, then a later edit of the same line on main)

| How | Result |
|---|---|
| Merge main into the branch | Conflict |
| Reset to main and push | Rejected, non-fast-forward |
| Commit with main's files and both as parents, then push | Accepted. Same files as main, contains the merge, and the next PR lists only the new file |
| Branch deleted on origin, reset to main and push | Accepted as a new branch |

## Reuse
- `joinRelease` (`crew/join-release.ts:8`) makes exactly the third row's commit. Only `crew continue` uses it.
- `restartAt` and `fastForward` (`core/fast-forward.ts`), `stay` and `treeHolder` keep a folder that somebody works in.
- `own-place-readers.test.ts` runs placement and the board on the same data. `REAL_GIT_CAP` leaves no room for a new real Git file, so extend one.

## Reported, not opened
- `handoff.md:184` and `references/crew/pr-moment.md:6` say never to open a second PR.
- Lanes in spec-branch mode have no PR of their own. They keep their branch and take in the next shared one.
- In spec-branch mode a design or ask phase still goes to `feat/<spec>`, also when the shared branch is `crew/…`.
- Copies of unsaved work are offered per phase, so the next phase isn't told about another phase's leftovers.

## Direction to test
Keep the name and restart the branch at main when its PR merged. Then no reader needs a second name, and "merged" has to mean "this branch lacks the merge" instead of "a PR with this name merged".

## Still open
1. Every reader that says "merged" by name: does it turn right once the branch contains the merge, and what does it need for that?
2. What a restart does to each state: commits after the merge, unsaved edits, a live session, an open claim, the folder gone.
3. What happens to ticks, merge proof and the stage shown when new work goes to a group whose document says merged.
4. What older installed versions do with a restarted branch.

## Neighbors
- `setup-and-check-workers`: related, finished. It gave setup and check phases a place of their own.
- `ship-completed-phases`: related, finished. It made `joinRelease`, the proof per phase and the next PR from a merged branch.
- `oversee-one-spec`: related, finished. It owns the rule that only `specLayout` decides the branch.
- No open spec touches these files.
