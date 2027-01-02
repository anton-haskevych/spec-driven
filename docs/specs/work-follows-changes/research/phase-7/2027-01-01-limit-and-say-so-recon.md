# Phase 7 recon: a check that stops says so (2027-01-01)

Two read-only explorers and the session's own trace. Paths are relative to `skills/spec/tools/`. No tests were run. One probe was: `os.setPriority(19)` in Bun 1.5.0 reaches `spawnSync` children and theirs, and a `timeout` ends a hanging child (one that ignores SIGTERM runs on).

## The seam

`look-main.ts --settle` → `openUpkeep` → `keep-current.ts:161 settle()` (lease, `seenNow`) → `sync/settle.ts settle()` → `recordSeenPrs` (judge, up to three writes) → `settleReleases` (`mainDocuments`, `settleLive`, `publishLive`) → `endingOf` → `noteJudged` and `synced.release_problem`.

- **Every local Git call goes through the runner given to `openUpkeep`, and none has a limit.** Remote calls pass their own (10 s, 30 s for the first history). `gh` uses the async runner with 10 s. So one wrapper with `timeoutMs ?? 20_000` in `look-main.ts` reaches all of them.
- All questions about merges pass `answerBook.asking` (`plan/git-answers.ts`). Answers are saved one by one, and a failed one is remembered for the job. The writes use `kept`.
- The order of specs is the same in each run (sorted paths). So specs whose Git hangs are asked first again each time.
- `SettleEnding.unsure` has spec → text and is dropped in `keep-current.ts:171-178`.

## What contradicts the phase file

1. **`crew/wait-shared.ts` is the wrong place to speak.** `watchCrew` also serves the coordinator, which ticks on any string. While it runs, the overseer's own wait never gets there (`wait-crew.ts:86,88`). The wait marks nothing as heard ("Only a tick notes that the overseer heard it", `wait-crew.ts:84`), and the overseer reads only the last line and ticks next (`oversee-crew.md:50,99`).
2. `wait-loop.ts:29`: an outage "wakes nobody, because nobody can do anything about it".
3. A command says lines only for `needs: "hub"` (`bring-up-to-date.ts:51-53`), so `crew tick` never does. It has `hearKept` for that (`tick-crew.ts:68`).

## Time limits make two wrong conclusions likely

- A shallow check that runs out of time reads as "cut clone" (`git-answers.ts:94-97`), and a `cat-file -e` that does reads as "missing" (`:72-74`). Both are saved in `unanswerable`, and boards stop calling the merge owed. Without a limit they hardly ever happened.
- Known and left: a silent `gh` for later runs reads as "none" (`release-observe.ts:149`), and is asked again on its schedule. A silent `ls-remote` in `stillPublished` reads as "policy changed".

## Reuse

- `workspaces/kept-folders.ts` (`hearKept`): read first, then select and mark in one `change`. Callers: the foreground tick, and `context` of a person.
- Crew's worker: `workers.some((w) => w.run && isSession(w, own))` in `release-left.ts:28` and `plan/upkeep-notice.ts:65`.
- `Refusal.waits` (`record/write.ts`): nothing is wrong with the change, it is tried again.
- `ranOutOfTime` (`core/run.ts`). `tests/many-merges.ts` has `gitFails`, `onlyWaits`, `untilDue`.

## Tests

- First: in `tests/simulator/next-settle.test.ts`, each Git takes 10 s on a board with more questions than fit. The settle ends within its minute, writes what is proven, the next round starts at once, and no question is asked twice. Fails today because the settle asks everything in one go. Needs: a clock that Git moves, in `many-merges.ts`.
- A hang on one commit: needs `gitHangsOn(kind)`.
- Said once: extend `tests/kept-folders.test.ts:60` (crew fixture) and `tests/no-waiting.test.ts:177` (beside a command).
- `one-settle.test.ts:126` expects a second look 60 s after a failure. That changes with a time to try again per spec.
- Near 250 lines: `tick-crew.ts` 235, `keep-current.ts` 228, `schema.ts` 248, `no-waiting.test.ts` 237, `many-merges.ts` 216.
