# Phase 1: persona council on the plan (2026-12-30)

Scope: a placement rule read by many callers, plus Git moves and folder cleanup. Council: Linus Torvalds (what Git really does, lost work, smells), Mark Seemann (coherence across all readers, layers), Michael Feathers (code phases unchanged, tests, maintainability), a flight-software engineer (states over time, clean code).
Inputs: the recon and preflight notes beside this file. Opinions only. Paths are under `skills/spec/tools/`.

## Verdicts

| Question | Linus | Seemann | Feathers | Flight |
|---|---|---|---|---|
| Places as a layout field, `placeOf` reads them | fits | fits | fits | fits |
| Moving to the base | fix how "own" is counted | split decision and action | only when the own branch was read | one path with `bringForward` |
| Cleanup | ancestry of a tip read now | fits | test each condition | other lanes' documents block it |

## Adopted

| What changes in the plan | Why |
|---|---|
| Code phases keep their three readings of a missing `pr:`. `placeOf` keeps the group undefined. `pick-up` and `worker-startup` branch only for own places. Today's name and base of a code phase without `pr:` beside a shared branch are pinned before the change | Feathers. `trees/place.ts` cuts it from main, `context/pick-up.ts:84` reads `finalPr.head` |
| `claim take` accepts the own folder of a phase begun elsewhere: when the session stands on the phase's own branch, activity in another folder doesn't refuse. Live claims still do | Seemann. Checked: `claims/rules.ts:77` refuses on any other folder in `wipIn` |
| A phase that only this checkout has gets its place from its own view, never `default` | Seemann, Linus. `trees/place-system.ts:114` builds the layout from the first view |
| A row that is ready only in another folder keeps the own folder as target | Seemann. `board/lanes.ts:164` replaces it |
| "Nothing of its own" is read from the branch's reflog: only created, reset or moved forward. Together with "origin has no such branch" it allows the sideways move. An unknown entry or no reflog means own work | Flight: after a release the shared branch is squashed and often deleted, and counting commits against other refs then never lets the folder go. Linus: a wrongly written exclude counts 0 and loses work. The reflog needs no new state, unlike the recorded commit Flight proposed |
| The sideways move is `checkout -B <branch> <sha>` with `--no-overwrite-ignore`, beside `fastForward` | Linus, tried: without it an ignored file is overwritten, with a ref name the upstream becomes main |
| Both moves share one path with `bringForward`. The base is read before the second look at who is there. Nothing moves when the own branch couldn't be read | Flight, Seemann, Feathers |
| A shared branch that origin no longer has means the default branch | Linus. `trees/acquire.ts:64` would use a stale ref or refuse |
| A folder with work of its own is told that its base went on, with the base's name | Seemann, Flight. Replaces the preflight's default to stay silent. The branch itself isn't touched |
| The base asks `waitsForRelease` | Seemann. `plan/docs/release-checks.ts:8` |
| Cleanup looks only at documents that the branch's own commits changed | Flight. A folder cut from the shared branch also has other lanes' documents, which differ once main edits them |
| "On origin" means the head is in a tip read now | Linus |

Tests: one agreement test (board, `trees place`, claim, with a phase begun in the spec's folder and a second check beside it), real Git for the moves in `trees-command.git.test.ts`, cleanup in `trees-prune.git.test.ts`, bases once in `pr-spec-layout.test.ts`.

## Not adopted, and why

- **Worker startup waits for phase 2** (Feathers). The phase names the file and the change is one lookup. True that nothing reaches it before phase 2, so its test comes there.
- **Remembering a `work/` branch whose phase changed kind** (Flight). Its commits are never deleted: only a folder whose head is in main can go, and only by a typed `trees prune`.
- **A phase of a spec that exists only on another branch keeps its own folder** (Seemann, `board/lanes.ts:211`). A folder cut from main would lack the spec. Such a row already says "publish it".
- **Recording the last placed commit in branch config** (Flight). See the reflog above.
- **`placeOf` returns a Result** (Seemann). With the view's own layout there is no missing case left.
