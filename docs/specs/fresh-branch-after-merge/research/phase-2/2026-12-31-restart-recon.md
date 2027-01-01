# Phase 2: recon of the restart (2026-12-31)

Paths are under `skills/spec/tools/`. One wave of two explorers, then the files themselves. Nothing was run.

## Seam
- `placeTree` (`trees/place.ts:93`) is the only way to a folder: `trees place` (`commands/trees.ts:48`), `launch` (`commands/launch.ts:52`), and every crew worker, local or cloud (`commands/crew/crew-launcher.ts:36` → `crew/prepare-worker.ts:43`). Found folder: holder, `keepFolder`, fetch, occupants again, `stay`, `bringForward`, `followBase` for own places. No folder: `addTree`, and only own places get a step after it (`:132`).
- `world.layout` comes from main's plan (`trees/place-system.ts:115`). `main.value.plans` is there too, so `previousDelivery(git, plans, spec)` can be asked.
- `placeOf` (`pr/phase-place.ts:21`) answers name and base for any phase, also without a group.
- The rule of phase 1 is in place: `pullOf`, `pullsOfBranch`, `provenIn`. `pullsOfBranch` leaves the head out.
- `advance` (`trees/freshness.ts:46`) is private. It checks the open branch, asks `stay` and fast-forwards.
- `assigned` is the folder alone (`dispatch.ts:140`). `Assignment.hasClaimed` exists (`crew/assignment.ts:26`).
- A second row in one folder is refused (`clashWith`, `crew/rules/crews.ts:195`), so "a crew worker was sent here" about the folder of a worker that claimed is that worker itself.
- Cloud: `cloudObjection` and `move` ask `blockedThere` before a folder exists, a refill asks it after placing (`crew-board.ts:240`). All three place through `cloudSteps.folder`, then `objection`, `claim`, `publish`. The push in `publishPhase` asks `closed(head)`, after the claim.
- Two-parent commits: `joinRelease` (`crew/join-release.ts`), `mergeSource` (`crew/prepare-cloud-branch.ts:82`), `bridgeCommit` and `mergeCommit` (`publish/sync-main.ts:103,113`).
- `documentsOf` (`context/pick-up.ts:89`) skips by the board's PR document, which has `mergedSha` (`plan/docs/pr-doc.ts:21`).

## The phase file against the code
- `whyCommitsWait` has the spec and the phase, but no plan. `moveBranch` has the board's view beside it (`sync/send-work.ts:129`), and its folder port has Git.
- `pulls` has the head as a column, not in `answer` only.
- `trees place … --json` gets no assignment (`crew/assignment.ts:64`). It stays as careful as today.

## Reuse
`fetchPublished`, `gitMergeEvidence(...).inHead` (fetches `refs/pull/N/head` only when missing), `mergeTree`, `advance`, `unread`, `storeMergedPull`. None adds a count in `lint/exceptions.json` when called through a port.

## Tests
- First test, `tests/trees-command.git.test.ts`, in "a folder that is behind its published branch": squash the branch on main, edit the same line there, commit once more in the folder, place. Expect both edits, every old commit in `git log`, and the line `starts again from main after PR #7, with the 1 later commit`. Command: `bun test ./skills/spec/tools/tests/trees-command.git.test.ts -t "starts again"`. Red: the line only says `existing`.
- Gap: that file has no PR row in a hub. `storeMergedPull` exists and has no head.
- The fast table in `trees-placement-ports.test.ts:172` takes the rest. Every `PlacementDeps` literal needs the new ports (`:17`, `:143`, `:184`, `own-place-readers.test.ts:34`).
- The simulator has no main, no merge commit and no second PR (`simulator/folders.ts:81`, `two-people.ts:50`).
- Sizes: `place.ts` 196, `send-work.ts` and `continue.ts` near 185. `trees-command.git.test.ts` is at 280 already.
