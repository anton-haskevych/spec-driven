# Phase 4 preflight: a clock for releases

Paths are relative to `skills/spec/tools/`.

## Findings that change the plan

1. **Two places would decide when.** `observeReleases` picks what to ask (`sync/release-observe.ts:70`) and `untilGitHubSays` says when to come back (`sync/settle-live.ts:90`), each over its own list. With "at once" for what didn't fit, a merge that only the second list has (same commit, another number or head) is due forever, and settles would follow each other without a pause. One place has to do both.
2. **"At once" and "the next read" aren't the same** (`sync/settle-ending.ts:14`). Today 0 means the next read, because nothing else can start one.
3. **A start needs a mark that isn't a read.** `started_for` with the real clock would hide a read that began before the settle and was stored after it (`judged-projects.ts:57`).
4. **Fresh by the clock alone.** 30 seconds after the check is enough, because sessions that wait refresh every 5 seconds.
5. **A merge whose time nobody knows** has no age. GitHub's lists have the recent ones, and the hub keeps what it saw (`mergeTimes`), so such a merge is old.

## Clean Architecture against the release half

`refresh` → `judged-projects` (is it time) → `settle` → `release-observe` (which ones, and when next) → `live-rules` (how long). The pause is a rule about a release and belongs beside the ten minutes in `plan/live-rules.ts`: pure, time passed in. The observer owns the queue, so it also says when it wants to come back. `settle-live.ts` keeps routes and proofs, and loses `FRESH_MS`, `mergeTimes` and its second list. SETTLE_RULES stays 1: no verdict changes, and the table isn't out yet.

## Amendments

1. `plan/live-rules.ts` gets `nextLook({ checked, merged, runs })`, a time: 30 s after the check in the first hour after the merge, 5 minutes on the first day, then an hour, also when nobody knows the merge time. Without runs and before ten minutes it is at the latest ten minutes after the merge. `releaseDecision` keeps its verdicts and shares the ten minutes.
2. `observeReleases` asks only merges whose time has come. Due at once: no row, a row of another number or head, and a row that was settled before files were needed. It returns the checks and `next`, the earliest time over the same queue, which is now when more than ten were due. The refusal by `checked >= at` goes. The lease already keeps two apart.
3. `settleLive` takes `again` from `next`. `untilGitHubSays` goes. No observation at all is a failure and waits five minutes.
4. `Upkeep.settle` passes the real time at which the settle began as `at`. `started_for` stays a read of the PRs. `again_at` becomes a real time, or null for the next read (`NEXT_READ`, used for a spec that was passed over).
5. `isDue`: a time has come, or a newer read than the last start with another stamp, no time, or no row. Starting one sets `again_at` to null, so nobody else starts one for that time, and a process that dies is followed by one with the next read.
6. Tests as in the recon. `manyMerges` gets a round that only moves the clock, and ages and results per kind of work.
7. `technical.md`, `code-map.md`, the comment in `hub/schema.ts` and the two ledger entries of phase 4 say what is true now.

## Defaults applied

- 30 s, 5 min and 1 h as proposed. A failed release follows the same table, so in its first hour it is asked every 30 s.
- A merge with an unknown time is asked hourly.
- "Growing pauses" come from the age of the merge, and nothing counts tries.

## Forks for you

None.
