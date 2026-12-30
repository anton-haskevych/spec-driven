---
date: 2026-12-30
phase: 7a
chunk: crew-costs (7a.1, 7a.2)
---

# Recon: where crew commands spend their time

*Source of record. Paths relative to `skills/spec/tools/`. Measured in the real CRM checkout (72 folders, 65 edited files), read-only commands with 2.133.0 on the real hub, the rest with this branch on a copy of the hub while every program that could change something was refused. Two explorers traced callers and tests.*

## Measured, one run each unless said otherwise, at load 15 to 25

| Command | Wall | Processor time | Largest parts |
|---|---|---|---|
| `list` | 1.0 to 1.4 s | 3.3 to 5.2 s | own folder's `git status` 0.8 to 1.8 s, a changed folder's 2.8 s, six `rev-list` 0.33 s, own work 1.0 s |
| `board ready` | 0.9 to 1.2 s | 2.8 to 4.2 s | the same, own status 1.3 to 2.6 s |
| `crew overseer` | 1.0 s | 1.5 s | `ps` 4 times 0.19 s, `rev-list` 0.32 s, own work 0.9 s |
| `crew tick --no-launch`, first | 3.8 s | 7.9 s | `git status` of two waiting folders 5.7 s, `ls-remote` 0.86 s of waiting, `ps` 12 times 0.5 s |
| the same, right after | 1.7 s | 2.0 s | `ps` 13 times 0.6 s, own work 1.2 s |
| check before a start (`readNow: "all"`) | 2.2 to 3.8 s | 3.8 to 5.3 s | 69 statuses with plain paths 2.6 to 4.3 s |
| `crew wait`, per minute | | 5 to 6 s | `ps` twice every 2 s, over half of it |
| coordinator, 18 minutes | | 96 s of its own | reads of all crews, `ps` beside it |

Eight at once with 2.133.0's code from a fresh copy, so main had moved too: `tick` 14.4 s each and 70 s of processor time together, `board ready` 16 s, `list` 6.7 s, load up to 140.

`git status` in CRM: all threads 0.2 s wall and 0.7 s of processor time, one thread 0.32 s and 0.32 s. Eight at once take 0.8 s either way. With plain paths (the start check) threads change nothing.
`ps` for eight pids costs 40 ms, all of it processor time and the caller waits.
SQL is cheap: main's 44 MB of documents take 50 ms.

**Why a copy looked faster in phase 6a:** its session was no session of the crew's kind and its own folder was clean. The real checkout has 65 edited files, six sessions with reported work (one `rev-list` each) and folders where somebody just stopped.

## Seam

- **Processes.** `checkSessionProcesses` (`sessions/proc-starts.ts:56`) is the one place that runs `ps -p`. `readClaudeWorkers` (`runtime/claude/workers.ts:16`) asks it for every list, and a tick makes a list per worker it looks at. `loadLiveSessions` (`sessions/live.ts:83`) asks it per board and check.
- **Waiting folders.** `boardObserver` (`commands/crew/observe-board.ts:20`) calls `loadBoardInputs` without `turnsLater`, so `startReads` (`workspaces/shared-look.ts:40`) reads two per look.
- **Who would read them instead.** `sync/look-main.ts:27`, started by `lookSoon({ folders: true })`. Only `beforeCommand` does that, and not for a `fresh` command. The coordinator's ticks don't pass there at all (`background-ticks.ts:85`).
- **Own and changed folders.** `editedFiles` (`workspaces/folders.ts:89`).
- **Reported work.** `commitsAhead` (`board/folder-look.ts:112`), one `rev-list --count` per folder. Only shown, no crew decides from it. All folders share one object store.
- **Origin.** `askOriginOnce` wraps a command (`dispatch.ts`) and not a background tick.

## What an old answer about processes would do

- Said live, died since: a slot or claim is free later. Safe.
- Said live, pid taken by a stranger: the same, until the answer runs out.
- Pid taken by another Claude session: its file has another start than the old answer, so a working worker would look ended. **Dangerous.** Only a match may be remembered, never a difference.
- A new session: not in the old answer, so it must be asked.
- Removing folders, taking over and closing act on "ended". That must always be asked anew.

## Recovery that hangs on the ticks' reads

A folder that couldn't be read is tried again only when its turn comes. `waitsForFolder` makes the coordinator tick again for it. When ticks stop reading, they have to start the look behind, or that phase stays held.

## Reuse

`turnsLater`, `readWaitingFolders`, `lookSoon`, `askOriginOnce`, `probeProcess`, `reachable` in `workspaces/history.ts`.

## Testing estimate

- First test: `tests/sessions-process-check.test.ts`, "a session proven to run is not asked about again while its process lives". Fails today with two `ps`. Command: `bun test ./skills/spec/tools/tests/sessions-process-check.test.ts`.
- Count for 7a.2: a new file in `tests/simulator/`, because `verify` always runs that folder. Eight crews with a worker each make a real `crewPass` on `manyFolders()`. Missing there: crew and worker rows, session files with a `ps` answer, a Claude host that reads them, and a separate count for `ps`. Each crew needs a runner of its own, because each tick is a process of its own.
- `one-search.test.ts:35-54, 94-113, 133` count the ticks' reads and have to follow them into the look behind.
- Near the cap: `board/load.ts` 244, `tick-crew.ts` 235, `crew-board.ts` 249.
