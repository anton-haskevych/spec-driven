# Phase 2 preflight: one start, and only when something moved

Paths are relative to `skills/spec/tools/`. Builds on the [recon](2027-01-01-one-start-recon.md).

## Findings that change the plan

1. **`docs_tip` in the stamp starts a settle for nothing.** It follows `main_tip`, and the settle moves it itself (`sync/settle.ts:46`). Every move of main would start two. `main_tip` and `main_name` cover a changed release policy.
2. **The times have to be compared with `prs_at`, not with the clock.** A settle at a read that was looked at already gets no answer about releases (`sync/release-observe.ts:57`), and `settle` refuses old answers anyway. "Again at the next read" is then `prs_at + 1`, which is exactly what task 2.3 asks for.
3. **A second settle at the same read would lose a fresh release.** The settle's own write moves the stamp, so one more starts at the same `prs_at`. `observeReleases` returns nothing, that reads as failed, and the fresh release waits five minutes. It has to answer with the stored checks instead.
4. **One text for several merges hides a fresh release behind a manual one** (`sync/settle-live.ts:76,81`). "Look again with the next read" has to come from all merges, beside how it ended.
5. **A batch of ten leaves merges that nobody looked at** (`release-observe.ts:44`). Today the next read takes them. They count as "next read" too, or a backlog takes five minutes for each ten.
6. **Blocked specs are what the judge gets of claims and unsent changes** (`publish-live.ts:14`). The stamp takes the same set, from one function, so a new phase of a spec that is claimed already starts nothing.
7. **Everything ends in five minutes at most until phase 6**, so `unsure` and `problems` have no reader yet. Columns can be added later.

## Canon against the change

- **SRP, fix here.** `upkeepOn.settle` takes the lease, decides and writes the reason. Who may run and how it ended move out: `sync/settle-turn.ts` (take, hand on, keep) and `sync/judged-projects.ts` (stamp, due, note).
- **House idiom.** Turns follow `record/sending-turn.ts`: work left and lease in one transaction, the turn handed to the process as JSON.
- **CQS, bites.** `startLook` answers with the end of the process for its other callers. The settle needs the number, so it gets a start of its own that shares the spawn.
- **Purity, bites.** `judged-projects.ts` may load no Git. `publish-live.ts` loads `record/write`, so the blocked set moves to a file without it.
- DDD: inert.

## Guards

`runtime-boundaries.test.ts` lets `sync/` load Git. The row for stores gets `sync/judged-projects`.

## Amendments: the plan

1. `hub/schema.ts`: `judged_projects (project, rules, stamp, judged_at, again_at)`, key `project, rules`, comes back from the remote. `SCHEMA` 34.
2. `sync/blocked-specs.ts`: `blockedSpecs(db, project)`, used by `publishable` and the stamp.
3. `sync/judged-projects.ts`: `SETTLE_RULES`, `stampOf(db, project)`, `isSettleDue(db, project, now)`, `noteJudged(db, …)`. Due: no row, another stamp, `again_at <= prs_at`, or a clock that went back. Stamp: record tip, main's name and tip, each PR through `prObservedOfRow` with its exact merge time, blocked specs.
4. `sync/settle-turn.ts`: `startSettleWhenDue(hub, project, now, start)` takes the turn with the starter's process number, starts, hands it on to the child's number, and gives it back when the start throws or starts nothing. `keepsSettling` confirms it in the child by epoch. The row and the end of the turn are one transaction, and none is written when the turn was lost.
5. `Upkeep.settle(turn)`. `UpkeepPorts.startSettle(turn): number | undefined` replaces `settleSoon`. `LookDoes` loses `settle`. `look-main --settle <turn>`.
6. Result: `{ end: "finished" | "not here" | "waits" | "failed", why?, nextRead? }`. `recordSeenPrs` returns its problem, and `settleLive`, `settle` and the port return the result. Failed wins over the others. `nextRead` comes from any half.
7. `nextRead`: a merge that isn't released, doesn't wait for a person, and was merged within the hour before the read or was never looked at. The merge time comes from the check, else from the PR in the hub.
8. `observeReleases` answers with the stored checks at a read that was looked at.
9. `release_problem` is still written for older versions.
10. Tests: `tests/settle-start.test.ts` for the turn and the stamp with a made-up settle, `one-settle.test.ts` for the real settle's endings. Then the table in `AGENTS.md`.

## Defaults applied

- `docs_tip` is not in the stamp, `unsure` and `problems` come with the phase that reads them.
- Waits "for a person" and "for time" are one ending with another reason, because only `nextRead` changes what happens.
- "Five minutes" means the first read of the PRs after five minutes.

## Forks for you

None.
