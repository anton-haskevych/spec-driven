# Phase 2a preflight

## Findings that change the plan

1. **"Clean" is not enough to protect a worker.** The phase says never move a lane while a worker is in it. `treeHolder` (`trees/find.ts:60`) ignores the caller's own session, so a worker's own `trees place` would move its folder after its commit was saved (`worker-startup.ts:45`). The move also needs: not an assigned worker's call, and no claim of this session in that folder.
2. **The pack can't name who stopped from session documents.** `session end` deletes them at hand-off (`handoff.md` §3). The record's commit authors stay.
3. **The branch's documents alone can be older than this checkout's.** With `docs: main` a review lands on main after the lane last published. Reading only the branch would hide it. Read the merge of both.
4. **Skipping a phase someone else holds would hide the very work the person wants to continue.** Once origin claims count as held, `execute tags` picks another phase. The pack must show the held phase's stop line as well.
5. **`remoteHeldClaims` hides an unreachable origin** (`claims/held.ts:34`). The pack has to say that claims were not checked.

## The plan

**Unit 1: one helper to move a folder.** `core/fast-forward.ts`: `branchPosition(git, local, published)` → `current | behind | diverged`, and `fastForward(git, target)` → ok, or the paths in the way, or Git's reason. Users: `syncMain`, `save.ts`, `plan/revision/publication.ts`, `acquire.ts` (position only), the new step. `core/origin-branch.ts`: `fetchOriginBranch(git, branch, ask)` → `fetched | absent | unreachable`, taken out of `addTree`.

**Unit 2: `trees place` brings the folder up to date (10.4).** `trees/bring-forward.ts`, called by `placeTree` through a new port for a `found` tree. Not for `assigned`, not when this session holds a claim there. It moves only to `origin/<its own branch>`, never to the spec branch. Result on the placement: moved by N, or not up to date and why (unsaved edits, went two ways, origin unreachable). Text: `Tree: … · existing · brought up to date (+3 commits)`, and a line `Not up to date: …` that also reaches a crew worker's brief through `freshTreeNotes`.

**Unit 3: the pack reads the branch's documents (2a.1).** `context/branch-documents.ts`: merge this checkout's commit with `origin/<branch>` in memory, list the spec's files that differ from this checkout, and return a `ReadSpecFile` that takes those from the merged tree and the rest from disk. `SpecSource` gets an optional reader. One line names the branch and the files.

**Unit 4: claims of other machines (2a.1).** Split the pure part out of `remoteHeldClaims`, so the pack can tell "none" from "not checked". Held phases of other machines join `held`.

**Unit 5: who stopped (2a.2).** `context/last-work.ts`, a pure function over the plan, the record's work commits, session documents, the claim and the branch's last commit. Shown for the picked phase and each skipped phase held elsewhere. Under an hour since the last sign it says "may still be working", after `design.md` → *Taking over someone's phase*. When no phase could be picked, the notes of those phases are shown too.

Network reads are one optional port on `ContextDeps`, given only by `systemContextDeps`. Codex and tests stay offline.

**Unit 6:** `resume.md`, `execute.md`.

## Canon

- Dependency direction holds: `core/` imports only `core/`, `trees/` and `context/` don't reach a host.
- `placeTree` stays free of Git, the new step is a port like `addTree`.
- Size: `commands/context.ts` 203 lines. New code goes to `context/`.
- Guard check: `runtime-boundaries.test.ts` covers `trees/` and every folder's `commands/` rule. Not blind here.

## Defaults applied

- A dirty folder is never moved, even when Git could do it without touching the edits.
- Taking over stays on the words "take it over". "Continue is enough" belongs to phase 7 (`technical.md` §5).
- Spec documents of a folder that exists only on the branch are not found, as today.

## Forks for you

None.
