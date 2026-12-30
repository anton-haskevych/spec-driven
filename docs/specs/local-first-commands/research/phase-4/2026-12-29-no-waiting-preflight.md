# Phase 4 preflight: no waiting for GitHub (2026-12-29)

Against `principles.md`, `AGENTS.md`, then the canon. Seam and false statements: the recon note beside this one.

## Findings that change the plan

1. **`live` answers two questions** (`shared-record.ts:15`): may I decide a start by this, and may I show it. They fall apart in this phase. Keep `live` (60 s) for whoever starts, delivers or removes. Looking and saving use "the last look didn't fail".
2. **`settle` belongs to no command** (SRP, `keep-current.ts:151`). `refresh` says that there is something to settle, a process of its own settles.
3. **`pick-up.ts` waits three times** after dispatch stopped waiting. Moving only dispatch would leave `context execute` as slow as before.
4. **`observedBranches` is a second, stricter copy of `pushedBranch`** (`cloud-tips.ts:33,44`). One question, one query (§8).
5. **A guard that can't see it:** `one-way-out.test.ts` compares names only, so a sub-action that starts to wait goes unnoticed. It has to compare what each command declares.

## Amended plan

1. **What a command needs.** `Command.needs` is required: `"none" | "hub" | "fresh"`, or a function of the arguments. Crew actions carry theirs in `CREW_ACTIONS` instead of `needsNoBoard`.
   - `fresh`: `claim take`, `claim release`, `launch`, `push`, `merge-back --push`, `resolve-docs --push`, `pr open | merge | hold`, `crew start | resume | tick | launch | continue | release`.
   - `hub`: `context`, `ready`, `list`, `board`, `phase`, `plan`, `question`, `card`, `owner`, `ship`, `focus`, `spec-status`, `page --json`, `claim list`, the other `pr` and `crew` actions.
   - `none`: what reads no board, or brings it up to date by itself (`publish-docs`, `finish`, `close-check`, `crew wait`, `pr wait`).
2. **`sync/look-behind.ts`:** for `hub`. The hub has this project, this clone and one good round: start a look when the last one is over 15 s old (at most one a minute, as hooks do) and go on. Otherwise wait for one round, as today. `run` loses `observed`, because a second look inside `crew direct` costs nothing.
3. **What is said.** When the last round failed: `GitHub hasn't answered since <time>. This is the last known state. Your own changes are saved here and go out when it's back.` One place, beside the answer (stderr), and on top of a pack, because a skill drops stderr. `<time>` is the last good answer. All other places stop saying age unless the last round failed.
4. **Settling in the background.** `sync/settle-main.ts`, started by whoever's round brought new PR data. `Upkeep.settle()` is what it runs.
5. **`context` from the hub.** Claims through `knownElsewhere`. Rounds also list `refs/spec-saved/*` and the branches of claims and of PR groups that aren't merged. New table for the copies. Those extra commits are fetched apart from the board, a few in each round, so one that can't be had never makes the board old.
6. **Hooks.** At session start and with a prompt: the project of the session's spec, or else of its folder, gets a look when one is due and a sender when something is left. Claude's matcher gets `startup`. Codex's file stays as it is, its first prompt does it.
7. **Cloud workers.** `cloudReader` asks `pushedBranch` for each worker. `observedBranches` goes.

Tests: (a) the one in the recon note, plus: nothing in the hub waits once, `fresh` still waits, a failed round is told with its time, a quiet hour is not. (b) `refresh` with new PR data starts settling and returns while settling hangs. (c) hook scripts: a session without a spec in a known project, and in a folder of no project. (d) one failed round, then `cloudReader` still answers. (e) a phase continued from another computer with origin away.

## Defaults applied

- `claim release` waits as before, because it pushes anyway.
- A look that a reading command starts may settle and send. Hooks do that today for every session with a spec.
- No setting for the 15 s or the minute.

## Forks for you

None.
