# Phase 4 recon: no waiting for GitHub (2026-12-29)

Paths are under `skills/spec/tools/`. Two read-only explorers, checked by the author at `0b765872e`. Nothing was run.

## The seam

`spec.ts` → `runForSession` → `run` (`dispatch.ts:149`) → `bringUpToDate` when `command.board(args)` → `openUpkeep` → `refresh` → one round (`sync/keep-current.ts`). The command then reads the hub: `readPlansAt`, `readShared`, `loadBoardInputs`. Its answer never needed the round, only what the round stored.

- **Result ignored.** `dispatch.ts:156` drops the answer of `bringUpToDate`, so an outage already means "go on with what the hub has", after up to 10 s for each Git call.
- **Settling.** `refresh` runs `settle` in the command that happened to read new PR data (`keep-current.ts:151`): board writes, `gh api`, `ls-remote`. Nobody reads `release_problem`. Settling looks at the whole board each time, so one that is missed is caught by the next.
- **Two paths of `context`.** The dispatch refresh, and `systemOriginReads` in `context/pick-up.ts`: `fetchClaims`, `pinDefault` of the phase's branch, `ls-remote refs/spec-saved/<spec>/*`. `readCopies` then fetches the copies of that phase.
- **Already live by themselves,** whatever dispatch does: crew ticks and launches (`observe-board.ts:17`), `secondLook`, `startHold`, `pr open`, `pr merge`, `plan apply`, `join`, `record export`, `crew release`, `crew continue`.
- **Decide from the hub alone and push live:** `claim take` (its first look), `push` and `merge-back --push` ("this session lost its phase", `push-gate.ts:27`), `launch` (which phase is free). These need the wait.

## False or missing in the phase text

1. **60 seconds gate more than words.** `isLive` (`record/shared-record.ts:13`) makes `record.live` and `base.fetch.ok` false after a minute. Without the refresh a hub command would call itself "offline" and refuse: `ship`, `owner` with an expected value (`spec-field-write.ts:36`), `ready --order` and previews (`preview-crew.ts:97`), an assigned worker's startup (`worker-startup.ts:52`). Files to touch miss these.
2. **Every place that shows age.** `board-lines.ts:15`, `render.ts:49`, `observed.ts:28`, `plan/progress.ts:32`. Each would say "cached" or "offline" on a healthy morning.
3. **`since` is stored and not carried.** `synced.problem_since` is only in `Freshness`. The last good answer is `min(record_at, claims_at)`.
4. **`lookSoon` starts nothing** for a project without a row, or whose main folder moved (`look-soon.ts:27`). Every command repaired that row until now through `rememberClone`.
5. **The hub lacks what `context` asks for:** saved copies ("Rounds don't ask for these"), and branches that are open in no folder here. Every group of a joined spec has a PR document with its branch (`missingPrDocs`), and claims carry theirs.
6. **A session without a spec wakes nothing.** `newsAtHook` ends when `newsOf` finds no listener. Claude's `SessionStart` misses `startup`.

## Reuse

`lookSoon` with its lease, `startLook`, `sendWhatIsLeft`, `projectHere`, `knownElsewhere` (claims of others from the hub), `pushedBranch` (what `observedBranches` should answer), `deps.upkeep` as the place for a stub, `sayingWhichHub` as the way to say something beside an answer that may be parsed.

## Tests

- First: with a hub that was read an hour ago and an `upkeep` whose `refresh` never ends, `run(["list"])` answers and one look was started. Fixture: `crewInHub` with `deps.upkeep`. **Gap:** starting a look can't be observed (`startLook` returns nothing under test).
- `observation.test.ts:101` expects a refresh inside a directed `plan show`. `board-round.ts` expects settling inside `refresh`. `tests/one-way-out.test.ts` reads `board`.
- `keep-current.ts` has 230 lines, `commands/context.ts` 261, `board/load.ts` 242.
- `lookSoon`, `wasAway` and the condition in `observedBranches` have no test.
