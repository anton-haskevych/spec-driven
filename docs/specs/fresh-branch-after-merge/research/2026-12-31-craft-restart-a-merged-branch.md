---
date: 2026-12-31
wave: 3
lens: craft
slug: restart-a-merged-branch
brief: product-brief.md
---

# Craft Recon — restart-a-merged-branch

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Paths are under `skills/spec/tools/`, tests under its `tests/`. Two explorers. Lines marked ✓ were opened, the rest is as reported.

## New pieces and the family each joins

| Piece | Joins | Rule that decides |
|---|---|---|
| Pure decision: does this branch go on from main | `endedBeforeCut` (`plan/pr-sync.ts:75` ✓), `publish/branch-rules.ts` ✓ | `*-rules.ts` stays pure. "Contains the merge" comes in as a fact |
| The move in an open folder | `bringForward`, `followBase` (`trees/freshness.ts` ✓), a member of `PlacementDeps` | Goes through `advance`, which asks `stay` right before the move |
| The move without a folder | `catchUp` (`trees/acquire.ts:63` ✓) | |
| The join | `joinRelease` (`crew/join-release.ts` ✓), made repeatable with a fixed author and date | A second copy would drift |
| The merged PR with merge commit, base and fork | `prOf` (`close/origin-seen.ts:41`), rows from `storedLists` and `toPrRows` | `loadPlaceWorld` already has the lists |
| The line that tells the agent | `freshnessLine` ✓ | A crew brief passes on four starts only (`launch/place-for-launch.ts:29` ✓) |

Style: named functions, a short "why" comment above, `Result<T>` for failures, 5 to 20 lines.
A push from `trees/` raises a count in `lint/exceptions.json`. `sync/` and `publish/` may push.

## Worth extracting
- One lookup for the three readers that repeat `seenPulls` and `pullOf`. Cost: `saved-edits-rules.test.ts` and `simulator/folders.ts` build their inputs by hand.
- `joinRelease` for both callers. Cost: its first direct test.

## Don't extract
- `rowForDoc` into `pullOf`, `branchHistory`, `nextPrProblem`, `tipsOf`: each answers another question.
- The six ancestry helpers into one: "no" and "unknown" differ on purpose.
- `followBase` and the restart: it requires a branch without work of its own.

## Tests

| Behavior | Extend | Kind |
|---|---|---|
| Restart or not, with every exception | New table beside the new rule. `trees-placement-ports.test.ts:173` for what keeps a folder still | Fast |
| Restart in a real folder | `trees-command.git.test.ts:109` | Real Git |
| Place, claim without a warning, commit is sent | `claim-command.git.test.ts:80` | Real Git |
| Sending, cloud, closing | `saved-edits-rules.test.ts:40`, `origin-seen.test.ts:68` | Fast |
| Stage without `delivery` | `plan-phase-stage.test.ts:10`, `release-credit.test.ts:141` | Fast |
| Second PR, named group and no `delivery` | `pr-merge.git.test.ts:209` ✓ | Real Git |
| Board and placement agree | `own-place-readers.test.ts:51` | Fast |
| Merge, then new work, in random orders | `simulator/two-people.test.ts`. `simulator/folders.ts:57` ✓ calls any push to a merged branch wrong and has to change | Simulator |

- Those three real Git files are the most a phase may name. The allowlist is full.
- **Create:** a merged PR that the hub knows in full, as an optional `gh` answer of `roundFor` (`after-round.ts:8`). `fakeGithub(...).squash` makes the merge.
- **Reuse:** `world`, `placed`, `phaseDoc`, `prDoc`, `Board`, `joinedRepo`.
- `scripts/phase-tests.ts` finds only fast tests that import a changed file. A rule in a file of its own gets one.

## Pinned today
- `plan-phase-stage.test.ts:18` ✓ expects "merged" without `delivery` and without evidence.
- `trees-command.git.test.ts:152`: unpublished commits hold a folder still.
- `release-hold.git.test.ts:204` must stay true: in spec-branch mode only `crew continue` starts the next branch.
- `pr-merge.git.test.ts:240`: the text that advises merging main, which can conflict.

## Texts that change
`commands/claim-branch.ts:18`, `publish/branch-rules.ts:20`, `pr/actions/next-pr.ts:30`, `references/tools/worktrees.md` (*Trees*, its answers, line 39, *Unsaved work*), `handoff.md:184` and `references/crew/pr-moment.md:6` ("Never open a second PR"), `references/start-phase.md`.

## Craft decisions for create
1. Where `joinRelease` lives, and its name.
2. Whether `SeenPull` gains the merge facts or the readers use `PrRow`.
3. What a merge commit missing from the clone means. "No" would call a good branch finished.
4. Where the push sits: the background sender or `publish/`.
5. Whether `phaseStage` gets evidence or the missing `delivery` is filled in once.

## Correction to wave 2
Closing a session reads the same rule (`close/origin-seen.ts:49` ✓), so four readers change, not three.
