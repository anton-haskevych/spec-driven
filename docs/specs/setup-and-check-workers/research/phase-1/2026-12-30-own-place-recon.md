---
date: 2026-12-30
lens: phase-exec
slug: own-place
---

# Recon — a place of its own

*Source of record, do not edit.* Paths are under `skills/spec/tools/`. Two explorers plus own reading. Nothing was run.

## Seam

- **Placing.** `placeTree` (`trees/place.ts:91`) → `groupPhases` (`:142`) collects every phase with the same `edges.pr`, also `undefined` → `prTreeName` → `findTree` (`trees/find.ts:44`: by branch, then by claims and activity) → found: `fetchPublished` + `bringForward`; else `addTree(name, baseBranchOf(…))`. Setup and check phases reach `feat/<spec>` because `edges.pr` is undefined.
- **Board.** `treeTarget` (`board/tree-target.ts:23`) repeats that rule and has no layout. `inputs.nodes` has the `specBranch`.
- **Picker.** `workKey` (`crew/pick.ts:51`) and `independent` (`:144`). A `code: false` phase is still passed over as "task phase" (`:121`).
- **Pick-up.** `documentsOf` (`context/pick-up.ts:77`) stops at `!claimed && !phase.code`.
- **Startup.** `verified` (`context/worker-startup.ts:58`) reads `layout.groups`.
- **Overlap.** `possibleOverlap` (`crew/workspace-overlap.ts:32`) calls an unknown branch "unknown workspace owner".
- **Holders.** `fetchedBranches` (`plan/tidy-holders.ts:34`) fetches `feat/<spec>*`.
- **Names.** `sharedBranchSpec` falls through to `specOfBranch` (`trees/naming.ts:21`), so it needs its own exclusion. No other place parses a spec from a branch name in a way that matters here.
- **Cleanup.** `findPrunable` (`trees/prune.ts:52`) → `finishedWork` decides the scope (`prune-rules.ts:66`) → `pruneCandidates` wants evidence → `applyPrune` with `whyFolderStays`, which checks edits and ignored files, not commits or documents.

## Reuse

- `pendingSpecDocs(git, main, source)` (`publish/snapshot.ts:99`): local, any commit. Empty means the documents are on main.
- `pinDefault` (`publish/snapshot.ts:31`) for a branch tip on origin, as lanes do in `prune.ts:91`.
- `fastForward` (`core/fast-forward.ts:20`), `standingOf` (`trees/freshness.ts:38`), `stay` (`place.ts:121`).

## Surprises

- `carriesOwnWork` says yes after any claim, because a claim sets the upstream (`prune.ts:148`, `commands/claim-branch.ts:16`). A claimed folder without commits therefore looks merged, and an unscoped `trees prune --apply` can take it while its phase is open. A branch that `finishedWork` knows and calls open is out of scope everywhere (`prune.ts:73-77`), which closes this for the new branches.
- Nothing answers "nothing of its own". Commits counted against the new base are wrong after the base changed from the shared branch to main.
- `freshnessLine` always names `origin/<own branch>`. For a base it would name the wrong one.
- `publishedHandoffs` (`commands/crew/tick-ports.ts:10`) looks only at code, so no handoff folder of these phases reaches the picker.
- `prune-rules.ts` is a pure rule file. It may import `pr/groups` only as a type.
- `docs/specs` phases with `code: false` and no kind keep today's place.

## Testing estimate

First test, `tests/pr-spec-layout.test.ts`: a setup phase beside a code phase without `pr:`, with and without a shared branch, gets `work/x/7`, folder `x-work-7`, the right base and only itself. Red because `placeOf` does not exist. Command: `bun test ./skills/spec/tools/tests/pr-spec-layout.test.ts`.

Factories suffice: `phaseState({ code: false, work: "setup" })`, `specLayout(state, { cutFrom, shipAlone: [] })`. Stub ports for `placeTree`. Real history only for the move to the base: extend `trees-command.git.test.ts`, and `trees-prune.git.test.ts` for cleanup, `join-tidy.git.test.ts` for holders. The real-Git list is full (69), so no new file. `independent` is not exported and setup is never picked: put the setup phase in `board.active`, or read `passedOver`. No test builds a `SpecLayout` by hand. No file nears 250 lines.
