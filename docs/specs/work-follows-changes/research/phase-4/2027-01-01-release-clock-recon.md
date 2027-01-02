# Phase 4 recon: where the time of a release comes from

Paths are relative to `skills/spec/tools/`. Two read-only explorers, and a read of every file named here.

## The seam

- `refresh` (`sync/keep-current.ts:146`) → `mayStartSettle` (`sync/judged-projects.ts:40`) → a process (`look-main.ts:23`, no round first) → `Upkeep.settle` (`keep-current.ts:161`) → `settle` → `settleLive` → `observeReleases` (`sync/release-observe.ts:55`) → `noteJudged`.
- `at` is `prs_at` on the whole way. It is the clock of the ten minutes (`plan/live-rules.ts:16`), of `checked`, of the day on the board (`settle-live.ts:81`) and of `again_at`.
- Three places tie a look to a new read of the PRs: `isDue` (`startedFor >= at`), `observeReleases` (any `checked >= at` ends the pass) and `noteJudged`.
- `untilGitHubSays` (`settle-live.ts:90`) works out the pause apart from the observer, which asks every open merge in every settle, whatever its age.

## What the code says beside the plan

- **Waiting sessions refresh every 5 s** (`crew/wait-loop.ts:16`, `page/refresh.ts:4`), though a round comes every 15 s and a read of the PRs every 30 s. So a time by the clock is noticed about 5 s late, and 30 s by the clock is as fast as each read.
- With a clock every later refresh is "after" the time. Something has to say that one was started, or 8 sessions start 8 before the first process takes its lease.
- `judged_projects` isn't on `origin/main` yet, so no other version reads it. `release_checks` is shared with 2.141, which gives up when any `checked` is newer than its read. Its next read goes on.
- A settled row without files (a policy came later) has a fresh `checked` and was never asked for files.
- A failed release stays failed for good in GitHub's answer until a later good run, and main moving starts a settle about 93 times a day. Today each of those asks GitHub about every open merge.

## Reuse

- `asksGitHub` already says whether GitHub has the word. `release_checks.merged` and `.checked` are enough for the time. No new column.
- `hub` `again_at` may be null, which `isDue` already reads as "with the next read".

## Testing

- First test: `tests/simulator/next-settle.test.ts`, real start and real settle. A merge without runs, 3 minutes old, and then only the clock moves: it is live ten minutes after the merge though nobody read the PRs again. Fails today, because a round without a new read starts nothing. `bun test ./skills/spec/tools/tests/simulator/next-settle.test.ts -t "without a new read"`.
- Missing: a round without a read in `manyMerges`, and releases of different ages and results there (`MERGED_AT` and `github.release` are one for all).
- The pauses are a pure table in `tests/live-rules.test.ts`.
- `release-observe.test.ts:25` pins that the same moment is refused. It has to say that the one that didn't fit is asked.
- The default board of `manyMerges` is exactly a day old, so its pauses change from five minutes to an hour. Tests that mean "within a day" need a younger board.
- No file gets near 250 lines (`keep-current.ts` has 228).
