# Preflight — a place of its own (2026-12-30)

## Findings that change the plan

1. **A base that is no longer an ancestor.** `fastForward` only moves forward (`core/fast-forward.ts:20`). A folder cut from the shared branch whose phase later waits for a merge has main as its base, which lacks the shared commits. Counting `HEAD...base` calls those "its own", so it would never move.
2. **An added folder can be old too.** `addTree` reuses a local branch left by a deleted folder (`trees/acquire.ts:39`). "At every start" covers this case as well as a found folder.
3. **A phase begun in the spec's folder.** `findTree` falls back to the folder that holds a claim or a tick (`trees/find.ts:47`). For these phases only the branch may count, as for the final PR (`treeOnBranch`).
4. **`placeOf` can't read everything from the layout.** Design, ask and kindless phases stay where they work today, and the layout doesn't list them. It needs the spec's state as well.
5. **Cleanup needs two things, not one.** The scope (`finishedWork`) and evidence of its own in `pruneCandidates`. The rule for open phases comes free with the first.
6. **`technical.md` lists the start check and `verify-start` as readers.** The phase file moves them to phase 2, which wins. So `independent` is seen in this phase only through work that is already active.

## Canon against unit

- **One home (principles §8).** `trees/place.ts` and `board/tree-target.ts` each collect the phases of a group. Both ask `placeOf` after this, so the rule leaves them.
- **Dependency rule.** `trees/naming.ts` makes the name, `pr/groups.ts` the layout, `pr/phase-place.ts` reads it. `prune-rules.ts` reads the field by type only.
- **OCP.** A new work kind must decide whether it has a place: an exhaustive `Record<WorkKind, boolean>` beside the kinds.
- **Command and query.** Whether to move is decided from facts, `fastForward` or a safe checkout moves.
- **Guards.** `runtime-boundaries` watches `prune-rules.ts`. `verify` runs the simulator, which does not model these folders: it gives every phase a `pr` group (`tests/simulator/plan.ts:55`). It can't see a wrong key here.

## The amended plan

1. `core/work-kind.ts`: which kinds work in a place of their own (setup, check).
2. `trees/naming.ts`: `workTreeName(spec, phase)`; `specOfBranch` reads it back; `sharedBranchSpec` never answers for it.
3. `pr/groups.ts`: `ownPlaces: Map<phase id, place>` in both layouts, never in `groups`. Base: default branch when `needsMerged` or `needsDeployed` is set, else `finalPr.head`, else default.
4. `pr/phase-place.ts`: `placeOf(state, layout, phase)` → name, base, phases, `isOwn`. A code phase's list leaves out phases with a place of their own.
5. `trees/place.ts` and `board/tree-target.ts` ask it. Own places are found by branch only.
6. New step in `placeTree` for own places, found or added on an existing branch: move to the base when the folder has no edits and no commit that only its own branch has. Forward when possible, else a checkout that refuses to overwrite files, and that only while the branch was never published. The usual reasons to stay hold. The line names the base.
7. `crew/pick.ts`: key `<spec>#work/<phase>`; beside any phase of its spec unless they share files.
8. `crew/workspace-overlap.ts`, `context/pick-up.ts`, `context/worker-startup.ts` read the place.
9. `plan/tidy-holders.ts` fetches `work/<spec>/*` too.
10. Cleanup: `finishedWork` knows these branches. Evidence: documents on main (`pendingSpecDocs`) and the head on origin (its own branch or its base).

First test: as in the recon note.

## Defaults applied

- A folder with commits of its own stays, and nothing is said about its base. Design: "nothing changes for the own branch".
- A cross-spec `needs-merged` also makes main the base, as `technical.md` words it.
- After a squash merge whose branch is gone from origin, an unused old folder counts as having commits and stays.
- The branch keeps the phase id as written.

## Forks for you

None.
