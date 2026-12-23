# Phase 6 preflight — one sync per project

Paths start at `skills/spec/tools/`. The plan under review is the phase entry, `technical.md` §3 and the recon note beside this file.

## Findings that change the plan

1. **A hub that is older than the last tick looks like news.** `crew wait` compares with facts the tick took from its own live reads (`crew/wait-project.ts:58-90`). Reading the hub instead would wake the overseer for nothing whenever the last round is older than the tick, and the plan doesn't mention it. The hub has to say when its fetch began, the run file when the sample was taken, and only a fetch that began after the sample is compared.
2. **Local main moves under a save.** `publish/save.ts:52-60,86-96` pins `HEAD`, pushes, then expects the same `HEAD`. A round that sees the pushed commit seconds later would move the folder first, and the save ends as interrupted. Changing commands hold `workspace.legacy-*` leases (`workspaces/coordination.ts`). So the folder moves only under the exclusive lease, and a busy one means "next round".
3. **`syncMain` refuses before it looks.** Local code commits are refused at `publish/sync-main.ts:36`, so commits a squash merge already brought to main never reach the content check. That check goes first. It can't look at main's tip alone: once main edits the same lines again the merge conflicts (tried). Each new commit on main is a candidate.
4. **A deleted claim without a row needs its event too.** The guard "skip a claim with a newer event" (`technical.md` §3) fails when the hub had not seen the claim before it was released: a late round would add it. `deleteClaim` writes its event whatever the row says.
5. **"Descends from the stored tip" can't always be answered.** With two clones the stored tip may be a commit this clone never fetched. That must skip, not reload. A record that was really replaced on the remote must still recover: when both commits are here and neither contains the other, everything is read again.
6. **The page's 60 s load stays until phase 7.** `loadPageModel` is the board load all commands share (`board/load.ts:68`), and `technical.md` §9 lists it under phase 7. Phase 6 deletes the page's own loop (`page/serve.ts:61`).
7. **`pr wait` keeps its own read.** It reads CI, which the round doesn't ask for (`pr/observe.ts:9`). It does keep the project in step while it waits.
8. **Sites named by the phase file are not all the network calls without a limit:** `publish/publish.ts:42`, `publish/push.ts:87` with hooks on, `publish/save-send.ts:75` with hooks on. A push that runs a project's pre-push hooks needs minutes, not 10 s.

## Canon against the sync

**Caller to result.** `crewWait` → `keepCurrent(since)` → lease → `sync/round.ts` (fetch, apply, folder) → hub tables and events → the wait compares hub facts with the run file.

- **Dependency rule.** Applying takes plain data (`Fetched`, `RecordChanges`), so it runs on a real hub in the simulator without Git. Git sits behind `sync/fetch.ts`. `observePrs` is passed in, as `technical.md` §1 says.
- **One place per fact.** Record rows are written only by `record/confirmed.ts`, claim rows only by `claims/claim-store.ts`. The round and a command that wrote itself both go through them, so both follow the same guards and write the same events.
- **Choke points exist already.** Record: `writeRecord` after `landed` (`record/write.ts:42`), because two callers replace `push`. Claims: `pushClaim` and `deleteClaim` (`claims/remote.ts:26,34`), which every take, withdrawal, release and settlement ends in. No command needs to know the hub.
- **Direction.** `record/ref.ts` gives its port a `confirmed(tip)`. `record/confirmed.ts` imports `hub/` and `core/` only, so nothing points back at `sync/`.
- **SRP.** `watchProject` mixes reading and judging. The hub facts (`board`, `remote`, `review`) become one function over the hub, used after a round and whenever another process wrote.
- **Pure rules** in `sync/rules.ts`: what to do with a fetched tip, which claims changed, what a commit concerns, when to ask GitHub. The purity test already covers that name.

## Guards

- `tests/runtime-boundaries.test.ts` already holds `sync/` and `claims/claim-store.ts` to their row and does see indirect imports (checked: `pr/observe.ts`, `plan/read-plans.ts`, `publish/sync-main.ts`, `workspaces/list.ts` reach no host).
- `knip.jsonc` ignores `hub/**` because nothing opened it. From here on something does. Whatever stays unused must be named, not hidden.
- No guard stops a test from writing `~/.spec-driven/hub.sqlite`. The test preload has to set `SPEC_HUB`.

## Amendments

1. `synced.fetched_at` is when the fetch *began*. The tick saves `sampled` with its facts. A wait compares only when `fetched_at > sampled`.
2. The main folder step takes `withWorkspaceLease` and gives up at once when it is held.
3. `syncMain`: content check first, over the new commits on main, then `reset --keep` through `core/fast-forward.ts`.
4. `fastForward` treats files that equal the target as no edit: stage exactly those, move, unstage when it still fails. All callers get it.
5. `deleteClaim` always writes its event.
6. The record step has four answers: walk, reload, skip, nothing.
7. The PRs to ask about are the record's open ones and those a wait names. A wait names them in `pulls`.
8. Add `sync/rules.ts`, `fetch.ts`, `round.ts`, `main-folder.ts`, `keep-current.ts`. No `send.ts` yet, phase 8 has the first thing to send.
9. Deleted: `crew/wait-board.ts` `advertisement`, `originSample`, `boardReader`; `reviewChange`; `commands/crew/monitor-batch.ts` and its test; `readTip` in the page; the tracking ref in `crew/file-stamps.ts`.

## Defaults applied

- A round is due after 15 s for waits and commands, 5 s for an open page, GitHub's PRs after 30 s.
- The coordinator checks local and remote together every 20 s.
- "Active branches" are the branches open in a folder of the clone.
- A commit that changes two specs gives one event per spec. A commit that only changes session documents gets its own kind, so nobody is woken by it.
- What keeps the main folder behind is one row and one event per reason, not one per round. The board shows it in phase 7.
- `Schema 2` adds tables only. Fetch facts live in `synced`, not in new columns of `projects`.
- A project without an origin has no rounds. Its claim files are not copied.

## Forks for you

None.
