---
date: 2026-12-22
wave: 2
lens: implementation
slug: hub-notices-handover-versions
brief: product-brief.md
---

# Recon Wave 2 — the hub, telling sessions, handover and closing, unused code and versions

*Source of record — do not edit. Distilled into the spec by `/spec create`.* Four researchers reported. Paths start at `skills/spec/tools/` unless noted. Points marked **checked** were repeated by the parent.

## Verified

- One SQLite file carries the load: 18 processes, 450 transactions, none lost, with WAL, `BEGIN IMMEDIATE` and a busy timeout. Killing writers left no damage.
- File watches in Bun arrive late or never. Reading the newest event number every 100–250 ms is cheap and missed nothing.
- No permanent process is needed for correct results. It only brings remote changes sooner.
- GitHub recommends at most 6 pushes a minute per repository. Claims go at once, other changes are grouped.
- A default Codex sandbox cannot write the hub, and cannot write the Git folder used today either.
- A session can be told in every state, except that a Codex hook cannot wake an idle session. Only a turn started through its app server can.
- Uncommitted edits never leave a machine. Picking up a spec does not update a folder that already exists. The close sentence claims more than close-check checks.
- Older versions treat a store that vanished or went stale as valid and empty. A store that changed shape makes them stop.
- **Checked:** Knip finds 133 production files, about 15,100 lines, that nothing refers to. Wave 1's figure of 29,100 lines was too high for a first deletion, because live code uses types from many of those files. About 236 files can go once those types move.

## Neighbors

- `codex-runtime-support` owns most of the unused code. Its phase 6 plans the same retirement.
- `overseer-continuity` owns replacing an overseer. It reads crew state this spec moves.
- `dead-workers-never-block` is finished. Its liveness rule is the one to keep.
- `fast-tests` phase 9 is affected by every test this spec deletes.

## Still open

- For each store: stop older versions or bridge them, and for how long.
- Linux behavior of locking, waking and Codex's sandbox.
- Whether Claude's background wake lasts for hours and in background sessions.

---

# Report: hub

## How proven systems build this, and what it means for the hub

**Scope.** I read the brief and both wave-1 notes, then official docs, source code and issue trackers, and ran small probes on this Mac. Bun was 1.5.0, SQLite 3.54.0, load average 28–30. "Tested" means I ran it. "Inferred" is my own reasoning. Nothing was run on Linux.

## Top line

1. **One SQLite file fits this load.** 18 processes made 450 read-then-write transactions with no errors and no lost updates. This needs WAL mode, `BEGIN IMMEDIATE` and a busy timeout. (High confidence)
2. **Don't rely on `fs.watch` to wake waiters.** On Bun it was seconds late or silent. Polling the event number every 100–250 ms is cheap, reliable and needs no daemon. (High on macOS, medium on Linux)
3. **A default-sandboxed Codex session cannot write `~/.spec-driven`.** It also cannot write `.git`, reach Unix sockets or use the network. This is not a new problem: today's stores in the Git folder are blocked too. (High)
4. **No long-running process is needed for correct results.** It only makes remote changes arrive faster. Beads removed its daemon. (Medium-high)
5. **SQLite does not solve the overlap with pre-hub versions.** They will keep writing the old files. This is the largest open design question.

### 1. SQLite with many processes

**Tested: 18 processes, 25 transactions each**

| Mode | Median / p95 / max | Result |
|---|---|---|
| WAL, IMMEDIATE, FULL sync | 1.7 / 31 / 181 ms | 450 of 450 |
| WAL, IMMEDIATE, NORMAL sync | 1.3 / 24 / 106 ms | 450 of 450 |
| WAL, DEFERRED | n/a | **176 of 450 failed** (`SQLITE_BUSY`, `BUSY_SNAPSHOT`) despite a 5 s timeout |
| Rollback journal, IMMEDIATE | 4.3 / 141 / 1,293 ms | 450 of 450 |

- **Why DEFERRED fails:** a read transaction cannot become a write once someone else has committed ([result codes](https://www.sqlite.org/rescode.html)). Codex takes the write slot before reading, for the same reason ([source](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/state/src/sqlite/busy_retry.rs)).
- **Defaults to override:**
  - `busy_timeout` is 0 in Bun on this Mac (tested). Codex and Beads use 5 s.
  - Sync level in WAL is NORMAL on this Mac (tested). Upstream's default is FULL. Set it explicitly.
- **Crash:** I killed 72 writers with `kill -9` mid-transaction. No half-written transactions, `quick_check` ok, slowest reopen 102 ms.
- **Power loss (not tested):** NORMAL stays consistent but can lose the last commits. FULL keeps them ([pragma docs](https://www.sqlite.org/pragma.html)). macOS also needs `fullfsync` for a true disk flush, and it is off by default.
- **Corruption bug in older SQLite:** the WAL-reset bug affects 3.7.0–3.51.2. It is fixed in 3.51.3, with backports in 3.50.7 and 3.44.6 ([WAL docs](https://www.sqlite.org/wal.html)). It is rare.
  - On Linux, Bun bundles SQLite. Bun 1.3.0 has 3.50.4, and 1.3.11–1.3.12 have 3.51.2: **both affected**. Bun 1.3.14 has 3.53.0 and 1.5.0 has 3.54.1: fixed.
  - On macOS, Bun uses Apple's copy, so it depends on the macOS version.
  - Check `sqlite_version()` before writing.
- **Closing:** a read-only connection left open at exit can take the write lock and block others ([bun#48317](https://github.com/oven-sh/bun/issues/48317), open). Always use `close(true)`.
- **Long readers:** an open read transaction stops the WAL from resetting. Mine grew from 0 to 7.6 MB in 600 writes, then truncated once the reader ended. Never hold a transaction across Git, network or host calls. Bun transactions are synchronous anyway.

**Locations to avoid**
- Network folders: WAL needs shared memory on one host. Codex uses rollback mode on NFS.
- Windows folders seen from WSL2 and Docker Desktop mounts ([beads#920](https://github.com/gastownhall/beads/issues/920), [#1242](https://github.com/gastownhall/beads/pull/1242)).
- Synced folders and worktrees (inferred).
- Never copy, rename or delete the file while it is open ([how to corrupt](https://www.sqlite.org/howtocorrupt.html)). Back up with `VACUUM INTO`.

**Schema changes while older versions run**
- Tested: after `ADD COLUMN`, an older connection's insert with named columns kept working. An insert without column names failed, and `SELECT *` returned the new column.
- **Codex is the closest precedent.** Older binaries ignore migrations newer than they know ([migrations.rs](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/state/src/migrations.rs)). The version check and migration share one transaction. File names carry a number (`state_5.sqlite`).
- Trade-off: a new file name is safe for a breaking change, but old and new versions then see different truths. For the hub, prefer additive changes only, plus a stored "minimum version allowed to write".

**Rebuild**
- Codex marks most of its stores "back up and rebuild", yet a damaged file still blocked startup for users ([codex#21750](https://github.com/openai/codex/issues/21750)). Rebuilding has to be automatic.
- Inferred: board, plans and claims can come back from Git, and workers from the hosts' lists. **Unsent changes cannot.** That argues for FULL sync and sending soon.

### 2. How a process learns another one committed

**Tested on macOS, Bun 1.5.0**

| Method | 60 writes, 120 ms apart | 300 writes, 2 ms apart |
|---|---|---|
| `fs.watch` on the WAL file | 2 events, median 3.8 s, max 7.5 s | **never fired** |
| `fs.watch` on a touched file or the folder | median 0.5 s, max 1.4 s | **never fired** |
| Poll `PRAGMA data_version` every 100 ms | max 100 ms | max 100 ms |
| Unix socket message | median 1.5 ms, max 25 ms | max 14 ms |

- **It is largely Bun, not only macOS.** On a watched file with 40 writes, Node delivered 40 events within 2 ms. Bun delivered 6, up to 331 ms late.
- **Matching open bugs:**
  - macOS: writes to a file the writer keeps open are not reported ([#44051](https://github.com/oven-sh/bun/issues/44051)).
  - macOS: watches go silent after `fseventsd` restarts ([#49665](https://github.com/oven-sh/bun/issues/49665)).
  - macOS: opening one watcher drops events for the others ([#44385](https://github.com/oven-sh/bun/issues/44385)).
  - Linux: the last writes of a burst never produce an event ([#45954](https://github.com/oven-sh/bun/issues/45954)).
- **This affects today's code.** `crew/wait-signals.ts` and `runtime/claude/job-signals.ts` use these watches, so their 20 s poll is doing real work.
- **Polling cost:** `data_version` took about 23 µs and `max(seq)` about 14 µs. `data_version` only compares within one open connection ([docs](https://www.sqlite.org/pragma.html)). `max(seq)` also works across short-lived processes.
- Sockets are fastest, but need a listener and are blocked in the Codex sandbox.
- **Limit:** polling the hub sees only what someone wrote there. A crashed worker writes nothing, so something must still check hosts and processes.

**Waking an agent, not just a process**
- **Claude:** a background hook with `asyncRewake` that exits with code 2 wakes the session ([hooks](https://code.claude.com/docs/en/hooks)).
- **Codex:** hooks add context during a turn or at its next safe point ([hooks](https://learn.chatgpt.com/docs/hooks.md)). There is no built-in wake for an idle session ([codex#20312](https://github.com/openai/codex/issues/20312), open). The repo's existing `turn/start` path is the available route.

### 3. Event list and catch-up

- **SQLite avoids the classic trap.** In Postgres, numbers are assigned before commit, so a reader can skip an event that commits late ([Dudycz](https://event-driven.io/en/ordering_in_postgres_outbox/)). SQLite has one writer at a time, so number order is commit order (inferred). My 450 events had no gaps.
- **What goes wrong in practice:**
  - **Cursor saved before delivery loses events.** `plan-version.ts:67` does this today. Save it after delivery and accept repeats, so every handler must tolerate a repeat.
  - **Pulled changes missing from the list.** Beads' `events` table is local only, so a watcher on it misses everything a pull brings in ([beads#5267](https://github.com/gastownhall/beads/issues/5267)). Applying a remote change must write its event in the same transaction.
  - **Rebuilt store (inferred).** Numbers restart, so an old cursor silently sees nothing. Store an id for the database and compare it.
  - **Pruned history (inferred).** A cursor older than the oldest kept event must trigger a full reload.
- **Trade-off:** keep current state in normal tables and use the list only for "what changed". Rebuilding state from events forces every old version to understand every new event type.

### 4. Sharing through Git refs

| Tool | Approach | Lesson |
|---|---|---|
| [git-bug](https://github.com/git-bug/git-bug/blob/master/doc/design/data-model.md) | One operation chain per item, logical clocks, merge commits | Users hit a stale repo-wide lock ([#1014](https://github.com/git-bug/git-bug/issues/1014)) and a viewer that blocked everyone ([#1556](https://github.com/git-bug/git-bug/issues/1556)). Both are fixed. Readers must never hold a lock |
| [Jujutsu](https://docs.jj-vcs.dev/latest/technical/concurrency/) | No locks. Diverged operation logs are merged and conflicts shown | Good for history, wrong for claims, which need one winner. Its Git-backed index can still corrupt ([#2193](https://github.com/jj-vcs/jj/issues/2193)) |
| [Radicle](https://radicle.dev/guides/protocol) | Each peer writes only its own namespace | No push conflicts, but readers must merge. Each user runs a node |
| [git-appraise](https://github.com/google/git-appraise) | Append-only notes, union merge | Simple. Archived, last push 2023 |
| Beads | SQLite plus Git, then Dolt from February 2026 | Moved for scale. Solo users disliked the server, so embedded became the default ([DoltHub](https://www.dolthub.com/blog/2026-04-02-restoring-beads-classic/), a vendor blog) |

- **What fits here:** the existing design is sound for two people. Keep one shared record with compare-and-swap, plus create-only claim refs. "First to reach the remote wins" needs exactly that. Per-machine refs would remove retries but add merge rules.
- **Push rate is a real constraint.** GitHub recommends at most **6 pushes per minute per repository** and 15 reads per second ([limits](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits)). These are recommendations, not enforced caps. Pushing after every change with 5+ sessions would exceed it. Send claims at once, batch the rest over several seconds, and take heartbeats off the shared record.
- A lost push reply does not mean failure. Re-read before resending. The outbox already does this for some writes.

### 5. Is a long-running process needed?

**No for correctness, yes only for background freshness.**

| Option | Gain | Cost |
|---|---|---|
| None: commands and waiters sync, one at a time through a lease row | Nothing to keep alive, versions mix freely | With nobody waiting, remote news arrives at the next command. A closing command must send or hand off its changes |
| On-demand helper: starts when needed, exits when idle | Seconds-level freshness | Startup races, version mismatch, orphans |
| launchd or systemd service | Always on | Installation, two platforms, against "nothing to set up" |

- **What users report:**
  - Beads: "Daemon took too long to start", then daemon removal ([#1344](https://github.com/gastownhall/beads/issues/1344), [PR #2356](https://github.com/gastownhall/beads/pull/2356)).
  - Its later database servers were left running for days, using up to 38% CPU each ([#4282](https://github.com/gastownhall/beads/issues/4282)).
- **Lesson for the coordinator:** it is pinned to one plugin version, and another version gets "Automatic starts are off". If kept, make it optional: hold its lease in the hub, exit when idle, and let every command work without it.

### 6. Can sandboxed Codex write `~/.spec-driven`?

**Not by default.** Tested with `codex sandbox` 0.179.0. I opened an existing file there for writing without changing it.

| Profile | `~/.spec-driven` | Project | `.git` | `/tmp` |
|---|---|---|---|---|
| `:workspace` | **denied** (readable) | yes | **denied** | yes |
| `:workspace` plus `"~/.spec-driven" = "write"` | yes | yes | **denied** | yes |

- **Docs agree.** Writes are limited to the workspace and temp folders. `.git` stays read-only, including the folder a worktree's `.git` file points to. Network is off ([permissions](https://learn.chatgpt.com/docs/permissions.md), [security](https://learn.chatgpt.com/docs/agent-approvals-security.md)).
- **Unix socket:** denied by default, worked once network was enabled (tested). A daemon is therefore not a way around the sandbox.
- **Reading from a read-only sandbox (tested):** works while the `-wal` and `-shm` files exist, fails when they don't. Apple's SQLite keeps them after closing. Linux normally deletes them ([Bun docs](https://bun.com/docs/runtime/sqlite)), so sandboxed reads there can fail when nobody else has the hub open.
- **Hooks look unsandboxed.** Codex's source starts local hook commands as plain processes ([command_runner.rs](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/hooks/src/engine/command_runner.rs)). The docs don't say. Claude's docs do say hooks run outside its sandbox ([sandboxing](https://code.claude.com/docs/en/sandboxing)).
- **This repo's code:** a syntax search of `skills`, `hooks` and `codex-hooks` found no sandbox or writable-folder handling. The only `.spec-driven` reference is `crew/machine-index.ts:16`. The plugin assumes full access.
- **Choice for the spec:** refuse clearly and name the one setting to add, or route writes through hooks. Hooks need the user's trust again whenever they change. Plugins adding writable folders themselves is not documented.

## Suggested shape

1. One module opens the hub: WAL, 5 s timeout, explicit FULL sync, IMMEDIATE for every write, `close(true)`, version check.
2. Each change writes state, event and unsent entry in one transaction. Git and host calls happen outside it.
3. Waiters poll `max(seq)` every 100–250 ms. Sockets and file watches are optional hints.
4. Sync runs under a lease row, batches pushes, and sends claims at once.
5. Additive schema only, named columns, no `SELECT *`, minimum-writer version from day one.
6. Automatic back-up-and-rebuild, tested by damaging the file.

## Not settled

- **Moving stores while pre-hub versions run.** For each fact, decide whether old versions are stopped or bridged. `writer-floor.json` and the record `layout` are the existing switches. Writing both places recreates the disagreement the brief wants gone.
- Linux behaviour: locking, file watching and the Codex sandbox there.
- Real power loss, and GitHub latency for frequent small pushes.
- Hooks in a live sandboxed Codex session, and whether Codex's `PLUGIN_DATA` folder is writable from sandboxed commands.
- Whether pre-daemon-removal Beads users lost data. My searches found no clear reports, which is weak evidence.

Probe scripts are in `/private/tmp/claude-501/s/366493942058/scratchpad/hubprobe`. No project files changed.

# Report: telling-sessions


## Recon: telling an open session that something it depends on changed

Versions checked: Claude Code 2.1.356 and codex-cli 0.179.0, on macOS. Linux statements come from docs only. Tool paths are relative to `~/IdeaProjects/claude-plugins/spec-driven/skills/spec/tools/`; other paths are relative to the repo root. "Inferred" means not observed. I ran no delivery probes. I only timed the existing hook scripts with fake payloads, and no state files were left behind.

Sources: [CC-hooks](https://code.claude.com/docs/en/hooks.md), [CC-msg](https://code.claude.com/docs/en/cross-session-messaging.md), [CC-bg](https://code.claude.com/docs/en/agent-view.md), [CC-plugin](https://code.claude.com/docs/en/plugins/components.md), [CC-tools](https://code.claude.com/docs/en/tools-reference.md), [CC-chan](https://code.claude.com/docs/en/channels-reference.md), [CX-hooks](https://learn.chatgpt.com/docs/hooks), [CX-app](https://learn.chatgpt.com/docs/app-server).

## Short answer by session state

| State | Claude Code | Codex |
|---|---|---|
| Working | Any tool hook can add text. A peer message is read between tool calls (CC-msg) | Tool hooks can add text. `turn/steer` adds input to the live turn |
| Idle at prompt | Ordinary hooks can't start a turn. These can: background Bash exit, `asyncRewake` exit 2, a peer message | **No hook can.** "Finishing a background hook doesn't start a new turn" (CX-hooks). Only `turn/start` from outside |
| Waiting in a background command | The command's exit re-invokes the session. A peer message should also start a turn (inferred: the session is idle) | The plugin keeps `crew wait` in a yielded shell, so the turn stays active and can be steered |
| Closed, then reopened | Nothing reaches it while closed. `SessionStart` (`source: resume`) can add text on return | Same `SessionStart`. The app server can also reopen the thread and start a turn |

## What works today

- **Claude plan notice** (`hooks/plan-changed.ts:18-46`)
  - Runs before Write/Edit/MultiEdit only, at most every 120 s, or 10 min after a failure.
  - Covers only specs this session was already shown. It compares that spec's own plan version, never its dependencies.
- **Codex plan notice** (`hooks/codex.ts:96-105`): before `apply_patch` only, its own spec only, never fetches.
- **Notice on load and on write:** `commands/context.ts` (`withBoardLines`) and `plan/write-notice.ts:39`. A reopened Claude session that runs `/spec` again gets it, because memory is a temp file keyed by session id (`plan/plan-version.ts:42-48`).
- **Claude background wait:** `crew wait` in background Bash (`oversee-crew.md:55-65`). Re-invocation on exit was observed (`docs/specs/oversee-crew-spec/research/phase-1/2026-10-12-1.0-probes.md:20`). Local interactive sessions have no time limit on background commands. Unattended ones (`-p`, SDK, CI, cloud) default to 30 min, 2 h maximum (CC-tools).
- **Codex push signal:** `runtime/codex/worker-signals.ts:51-57` listens for `thread/status/changed` and reconnects after 1 s. It wakes the waiting process, not a model.
- **Codex messaging:** `runtime/codex/worker-message.ts:157-203` steers an active turn, or runs `thread/resume` then `turn/start` with `--resume`. It works only for workers owned by the current crew run (`:89-98`), not ordinary sessions.
- **Claude messaging:** text only. The writer is told to use SendMessage (`commands/phase/overseer-notice.ts:31-35`), and that lookup reads Claude sessions only.
- **Coordinator:** 500 ms loop, 20 s local and 60 s remote checks (`crew/coordinator.ts`). It launches and settles work but wakes no model: an absent owner "sees pending decisions on return" (`oversee-crew.md`, Routine scheduling).

## Hook events that can carry text to the model

**Claude** (CC-hooks)
- **Yes:** SessionStart, UserPromptSubmit, UserPromptExpansion, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, SubagentStart, SubagentStop, Stop, PostModelSwitch. TeammateIdle can, by blocking.
- **No:** Notification (including `idle_prompt`, about 60 s after a reply), FileChanged, CwdChanged, SessionEnd, PostCompact, StopFailure, Interrupt, ConfigChange. PreCompact text only shapes the summary.
- `PostToolBatch` fires once per batch, before the next model call. `PostToolUse` fires once per tool, concurrently.
- `UserPromptSubmit` also fires for turns started by a peer message, a scheduled task or a background subagent. Background-shell completion is not in that list.
- `Stop` context or a block continues the turn, capped at 8 in a row. The count resets on a tool call.
- Limit: 10,000 characters per string. Beyond that the model gets a file path and a preview.

**Codex** (CX-hooks)
- **Yes:** SessionStart, SubagentStart, UserPromptSubmit, PreToolUse, PostToolUse, and Stop/SubagentStop by blocking.
- **No:** SessionEnd, PermissionRequest, Pre/PostCompact, Pre/PostModelRequest. Interrupt gives only a `systemMessage`.
- Hosted tools such as WebSearch fire no tool hooks. `write_stdin` doesn't re-run PreToolUse.
- Limit: about 2,500 tokens by default. The plugin cuts at 6,000 characters (`hooks/codex.ts:121`).

`~/.claude/hooks/REFERENCE.md` is out of date: it lacks PostToolBatch, `async`/`asyncRewake`, and the 8-block cap.

## Possible but unused

A search of `skills/`, `hooks/` and `codex-hooks/` found none of these in use.

1. **`asyncRewake` command hook (Claude).** Runs in the background; exit 2 "wakes an idle session immediately" (CC-hooks). Its `timeout` is enforced (default 600 s), and each firing starts another process. `docs/specs/overseers-never-stall/investigation.md:105,117` planned a spike for runs over 30 min. I found no recorded result.
2. **Plugin monitors (Claude).** `monitors/monitors.json` starts a process per session, `always` or `on-skill-invoke:<skill>`, and each printed line reaches Claude (CC-plugin).
   - Not under `-p`; runs outside the sandbox; the manifest key is still `experimental`.
   - The docs I read don't state idle wake, `--bg` or resume behavior.
   - A running monitor counts as "working" for background sessions (CC-bg). `runtime/claude/workers.ts:90` treats `drainableMonitors !== 0` as still busy. Whether plugin monitors count there is unknown.
3. **Claude inbox socket.** Every live session has one, and scripts or hooks may post to it (CC-msg). The path is in `CLAUDE_CODE_MESSAGING_SOCKET`. All six live session files on this Mac also carry `messagingSocketPath`; that field is undocumented in what I read. I did not find the message line format.
4. **`SessionStart` on resume, both hosts.** `ROADMAP.md:17` currently rules out a SessionStart hook.
5. **`thread/inject_items` (Codex).** Adds persisted history to a loaded thread without starting a turn (CX-app).
6. **`notify_when_idle` (Claude).** One-shot, same machine, 12 h expiry. Deliberately rejected at `oversee-crew.md:64`: idle can't tell done from asking.
7. **Reopening a closed Claude session:** `claude --bg --resume <id>` (`claude --help`).

## SendMessage and approval

Default when `crossSessionInbound` is unset, as it is here (CC-msg):

| Sender → receiver | Result |
|---|---|
| Bypass → bypass | Delivered |
| Prompting → prompting (auto, acceptEdits and dontAsk count as prompting) | Delivered |
| Prompting → bypass | **Held for approval** |
| Bypass → prompting | **Held for approval** |

- An unanswered hold is dropped after 5 min by default. The Desktop app and `-p` can't show the dialog. An unattended background session keeps it open until someone attaches.
- **A script that is not the receiving session's own child has no permission class, so a bypass session holds its message.** A session's own child is delivered. On macOS that is checked by the live process or by `CLAUDE_CODE_MESSAGING_TOKEN`; on Linux it also works after the child exits.
- Limits: 50 queued messages, identical repeats dropped, bursts refused. "Sent" does not mean read. Each delivery costs usage like a prompt.
- A `--bg` session is addressed by launch name, never id; a reused name goes to the newest (`docs/specs/oversee-crew-spec/ledger/gotcha-bg-sessions-are-messaged-by-name.md`).
- A message never counts as the user's approval.

Codex app-server input arrives as user input. I found no equivalent approval hold.

## Impossible or unreliable

- **Codex idle wake from a hook:** impossible (CX-hooks).
- **Claude `async: true` when idle:** waits for the next user interaction. Only `asyncRewake` wakes it.
- **FileChanged as a notice:** it sees changes from any process but can only show the user a brief terminal line.
- **Custom channels (Claude):** research preview. Our own needs `--dangerously-load-development-channels` at every start, and events are dropped silently if not loaded (CC-chan).
- **Monitor tool:** expires after 30 min at most and must be re-armed.
- **Skill hooks after reopening:** `claude --resume` loses all `/spec` frontmatter hooks until `/spec` runs again. Probed on 2.1.332 (`docs/specs/safe-to-close/research/2026-11-28-wave-2-hooks-reconcile-conflicts.md:24-25`); current docs agree. Only plugin-level hooks survive.
- **Codex steering:** `turn/steer` needs the exact active turn id and fails with no active turn. Docs don't say what a user-input `turn/start` does during an active turn.
- **Codex reach:** `runtime/codex/probe.ts` has a separate path for Desktop threads missing from the daemon's loaded list. Not every open Codex session is necessarily reachable through the daemon (inferred). Two clients on one thread is undocumented.
- **Background Claude process:** may be stopped after an hour idle; replying or attaching restarts it. Whether SendMessage does is not documented.

## Cost

Median of 11 runs per script, including about 12 ms of shell start. M1 Pro under heavy load (load average about 24), so treat as rough. Bare `bun -e 0` measured 46 ms and an in-memory `bun:sqlite` query 32 ms, so the differences are mostly noise: **process start dominates.**

| Hook | Median | Max |
|---|---|---|
| `spec-writes` | 33 ms | 59 |
| `context-budget` (no transcript to read) | 36 ms | 46 |
| `plan-changed` (nothing to check) | 67 ms | 180 |
| `unsaved-work` (Stop) | 41 ms | 130 |
| `codex.ts` PostToolUse, no spec | 85 ms | 236 |
| `codex.ts` Stop, no spec | 103 ms | 304 |

- **Plain Claude session, never `/spec`:** one process per edit and one per Stop (`hooks/hooks.json`). Nothing on Bash, Read or Grep.
- **Plain Codex session:** one process after **every** hooked tool call, because PostToolUse has no matcher (`codex-hooks/hooks.json`), plus Stop and SessionEnd. It exits early (`hooks/codex.ts:38`) but still pays the start.
- **Claude `/spec` session:** one process after every tool call, five per edit (two before, three after). Same-event hooks run in parallel. When due, `plan-changed` can also hold an edit for a fetch of up to 3 s.
- A plugin-level per-tool hook on Claude would add a process start to every tool call in every project. Claude's `if` filter avoids spawning, but only on tool events and only by tool pattern, not by "is this a spec session".

## Risks

1. **A subagent can swallow the notice.** Tool hooks fire inside subagents, but `plan-changed.ts:25-41` never checks `agent_id`, and `noticePlanChange` marks the change as shown (`plan/plan-version.ts:67`). The main session may never see it (inferred). `context-budget.ts:42` does check.
2. **Notices are at most once.** Memory is written before the text is delivered, so a hook that times out after that loses it.
3. **Closing Codex erases what it had seen.** SessionEnd removes the scope and plan memory (`hooks/codex-scope.ts:72-83`), so a reopened thread has no baseline.
4. **Codex plugin hooks can go silent after any update.** The bundle is fingerprinted, so changed content needs review again and is skipped until trusted (`docs/specs/codex-runtime-support/ledger/gotcha-codex-plugin-hook-review.md`; CX-hooks). `~/.codex/config.toml` holds trust entries for this plugin; I did not check them against the installed version.
5. **Unconfirmed Codex sends must not be repeated** (`runtime/codex/worker-message.ts:117,159,201`).
6. **Text-only turns and long single tool calls** give tool hooks no chance to fire. Stop is the next chance.
7. **Wording matters.** Claude docs warn that hook text phrased as system commands can trigger injection defenses; factual statements are advised.

## Still unknown

- Whether `asyncRewake` survives hours, `--bg` sessions and laptop sleep.
- Whether plugin monitors wake an idle session, run in `--bg`, and return on resume.
- The inbox socket's message format, and whether it is stable for third-party use.
- Whether SendMessage restarts a background session whose process has exited.
- Codex `turn/start` during an active turn, and on a thread open in Desktop.
- Any of this on Linux in practice.

# Report: handover-and-closing

## Recon: continuing a spec on another machine, and closing a session

I read code at `78626018` and ran no tests. Repo root is `~/IdeaProjects/claude-plugins/spec-driven` (AGENTS.md is there, not one level up). Code paths start at `skills/spec/tools/`; `*.md` paths start at `skills/spec/`. "Inferred" means read from code, not observed. This covers the ordinary path. Codex also has 10 handoff files (1,454 lines) in `runtime/codex/*handoff*`, which I did not trace.

## Main findings

1. **An existing local folder is not updated on pickup.** `trees place` fetches the branch only when it adds a folder. A folder it finds is returned as is.
2. **The resume pack does not show the other person's claim.** It reads local claim files only, so it can suggest a phase that is still held elsewhere.
3. **Uncommitted edits never leave the machine.** Only counts travel, and the resume pack omits even those.
4. **The close sentence says more than close-check checked.** "I wrote everything I learned into the docs, reconciled" is fixed text. Nothing checks the note, ledger, status, claims or cleanup.
5. **The verdict comes before claim release, session end and prune.** If one of those fails, only prose withholds the sentence.

### 1. One person stops, another continues

### How each thing travels

| Thing | How it reaches the other machine | If the laptop just closes |
|---|---|---|
| Commits | First push at claim (`commands/claim-push.ts:9-18`). Then after each commit if there is no PR or a draft; with a ready PR, once at chunk end (`execute.md:66-68,136`). On the board, a code-task tick also pushes, whatever the PR state (`plan/record-tick.ts:50-58`) | Commits since the last push stay local. A failed push doesn't stop work (`execute.md:70`) |
| Uncommitted edits | They don't. A tick only prints "N edited files are not in this commit" (`record-tick.ts:59-60`) | Stay on that machine |
| Progress, board spec | At once, with commit evidence. If origin is unreachable, queued locally | Current to the last tick; finished but unticked work looks open |
| Progress, file spec | A tick edits the worktree file (`plan/file-writer.ts:22-28`) and needs commit plus publish | Lost to the other person |
| Hand-off note, board | `phase note` writes the phase record (`plan/ops/phase-state.ts:68-85`) | **Never written.** `update.md:112-115` says to hold it "mentally" until handoff |
| Note for a PR group | Always a file, even on the board (`plan/phase-notes.ts:10-17`, `handoff.md:65`) | Needs commit and publish |
| Questions, board | `phase park` writes a question document at once | Safe if parked; one only asked in chat is lost |
| Ledger, design, code map | Files; reach main through `publish-docs` at phase close or handoff | Local, or on the feature branch only |
| Claim | `refs/spec-claims/...` on origin | Stays. Never expires or reads as done (`claims/rules.ts:15-17`) |
| Folder | Not moved. Recreated from `origin/<branch>` (`trees/acquire.ts:44-52`), with `.worktreeinclude` files copied from the second person's own main checkout (`trees/place-system.ts:51-61`) | Same |

### What the second session reads, in order

1. **Resume pack** (`context/packs.ts:81-96`): status table, ready set, notes, next chunk, playbooks, related specs, doctor.
   - Plan, notes and questions come from a fresh board fetch (`plan/read-plans.ts:142-145`).
   - **Prose, ledger, settings and PR-group notes come from the current checkout** (`commands/context.ts:130-175`). `resume.md` never runs `sync-main`; only prep, create and review do (`prep.md:35`, `create.md:13`, `review.md:19`).
   - The note prints without author or time, though the record stores both (`phase-notes.ts:20-26`).
   - Other sessions are listed for 24 hours. The line omits the stored `ahead` and `edited` counts (`sessions/list.ts:11,42-50`).
   - Claims come from `heldByOthers`, which reads only the local claims folder (`claims/live.ts:29-44`).
2. **After the user confirms:** execute pack, `trees place`, `join`, `claim take` (`execute.md:39-58`).

### Where it breaks

- **Stale folder** (inferred). `trees/place.ts:84-93` returns a found folder without a fetch.
  - The claim's push fetches only the base branch (`publish/push.ts:56`) and is then rejected as behind. It prints one line, "is not on origin yet" (`claim-push.ts:16-17`).
  - The first code tick refuses for the same reason (`record-tick.ts:54`).
  - After a **clean** handoff the claim is already released, so "their work is on `<branch>`" (`commands/claim.ts:123-128`) never prints. Nothing else says to pull.
- **Diverged branch, new folder.** `addTree` detects it (`acquire.ts:45-47`), but the ordinary placement output drops it (`commands/trees.ts:68-79`). Only crew briefs show it (`crew/left-work.ts:20-26`).
- **Claim left behind.** The take is refused until the user says "take it over" (`commands/claim.ts:130-134`, `execute.md:57`). The board flags a remote claim only after 3 days (`board/attention.ts:22,78-83`).
- **Unsaved-work warning is weak.**
  - A session's counts are stamped only on board writes (`sessions/stamp.ts:70-82`).
  - The board shows a row after 3 quiet hours (`board/unsaved-work.ts:8,22`); documents over 7 days old are ignored (`sessions/list.ts:13`).
  - Local recounting skips documents that said zero (`board/local-work.ts:12`), so edits made after the last clean write are never flagged.
- **Stop hook covers only spec documents** written with edit tools, never code. It warns once per checkout and lets the session stop (`hooks/unsaved-work.ts:50-63`, `hooks/spec-writes.ts:19-32`).
- **No hook saves anything at session end.** Claude has no SessionEnd hook (`hooks/hooks.json`). Codex's only clears scope (`hooks/codex.ts:42-44`).
- **PR regrouped only on a branch.** Placement uses the group on the base and can cut the wrong folder (ledger: `gotcha-trees-place-reads-pr-group-from-base`).

### 2. Closing a session

### Steps in order (`handoff.md`)

"Agent" means nothing in code notices if it is skipped.

| Step | Where | Reads or decides | Enforced by |
|---|---|---|---|
| Match commits to tasks, tick | §1, `update.md:30-43` | `git log -20`, judgment | Agent. Code verifies the push, not that the task is done |
| Status draft/active/done | `update.md:147-151` | Agent judges from `ready` | Agent. The doctor checks only that the value is allowed (`doctor/spec-meta.ts:14-19`) |
| Learnings to ledger | §2, `handoff.md:54-58` | Memory | Agent. Doctor checks format and index |
| Note, or clear it | `handoff.md:60-105` | "Clean boundary", 3 prose conditions | Agent |
| Reconcile design, technical, phase prose, superseded lessons | `handoff.md:107-116` | Memory of the session | Agent |
| Doctor | `handoff.md:129-135` | Files plus **last-fetched** board (`plan/read-plans.ts:161-163`) | Agent runs it; close-check doesn't |
| Commit | `handoff.md:137-155` | `git status` | close-check |
| Send: `publish-docs`, `push` or `merge-back --push` | `handoff.md:157-174` | `docs:` setting, lane or not | close-check |
| `join --tidy` | `handoff.md:176` | Local folders and `origin/feat/<spec>*` (`plan/tidy-holders.ts:24-34`) | Agent |
| **close-check** | `handoff.md:178` | See below | Agent runs it |
| Claim release | `handoff.md:184` | Origin first, then local (`commands/claim.ts:180-195`) | Agent; code refuses if origin doesn't confirm |
| `session end` | `handoff.md:184` | Deletes the session document (`commands/session.ts:62-84`) | Agent |
| `trees prune --auto` | `handoff.md:186` | See Cleanup | Agent |
| Stop servers | `handoff.md:211` (crew), `babysit.md:164` (hold) | Memory | Agent; no such step for ordinary sessions |

Investigation journals (the separate `journal` skill) appear nowhere in this flow.

### Which copy is right

- **Plan, progress, status, questions:** the board, once joined. Hand ticks in files show as "Tree is ahead of the board" (`context/board-lines.ts:21-32`).
- **Documents:** main, through a three-way merge. Conflicts go to `resolve-docs`: the agent keeps both sides, or the newer single value (`SKILL.md:164`).
- **Interrupted publish:** the saved attempt is checked before anything is resent (`publish/save-attempt.ts:93-115`, `publish/save.ts:41-63`).

### How close-check decides

`commands/close-check.ts:27-45` gathers facts, then the first matching rule wins (`close/verdict.ts:62-78`):

1. An unfinished publish blocks first (`close-check.ts:36-38`).
2. This spec's uncommitted docs, then uncommitted code (not on main).
3. Origin unreachable or slow.
4. A queued, refused or blocked board change for this spec (`close/board.ts:17-32`).
5. Unpushed commits, unpublished docs, lane not merged back.
6. PR closed, wrong base, code after merge, or phases done with no PR.

- **Good:** any unreadable fact blocks, and the board tip is re-read before the verdict (`close/plan.ts:37-42`).
- **By design:** it covers only this checkout and spec (`docs/specs/safe-to-close/ledger/decision-close-scoped-to-session.md`). Uncommitted code in the main checkout is only an "Also here" line (`close-check.ts:86-95`).
- **Not checked:** claims, open questions, missing or stale note, status against phases, doctor errors, stashes, other branches or folders of this spec, running processes, leftover folders.
- **Deleted docs are missed.** It reads only the `publish` list (`close/gather.ts:116-121`), and `publish-docs` never sends deletions. A PR-group note, or any note of a file spec, removed at a clean boundary stays on main until the PR merges. The verdict still says safe (inferred; ledger: `gotcha-publish-docs-skips-deleted-files`).
- **It reports one blocker at a time,** so several problems take several runs.

### Cleanup

- **Scope:** folders under the placement root, group finished, commits proven on origin, no session, claim or reservation (`trees/prune.ts:47-100`, `prune-rules.ts:47-55`, `prune-guard.ts:42-66`). Git itself refuses a folder with visible edits.
- **A session never removes its own folder** (`prune.ts:143-144`, `trees/find.ts:93-97`). It waits for a later handoff of the same spec, so a spec's last folder has no later handoff to remove it.
- **Babysit never prunes or ends its session document.** It only releases the claim and runs close-check (`babysit.md:132,163`), though it is the session that sees the merge. `handoff.md` is the only mode file that runs prune or `session end`; prep, create and review register but never end.
- **The result arrives late.** Prune runs in the background and reports as "last run" next time (`trees/prune-background.ts:126-147`).
- **Never removed:** folders Git doesn't list (named only, `trees/strays.ts`) and folders other tools made. Prune deletes local branches, not remote ones.

### 3. Same question, several deciders

| Question | Deciders |
|---|---|
| Uncommitted work? | `uncommittedPaths`, `unsavedPaths` (`workspaces/changes.ts:76,101`); `unsavedEdits`, `hasUncommittedChanges` (`trees/uncommitted.ts:27,35`); `unsavedCodePaths` (`publish/push.ts:40`); `notReady`, tracked files only (`publish/merge-back.ts:94`) |
| Commits on the remote? | close-check's named refs (`close/gather.ts:99-106`); any remote ref (`changes.ts:84`); `mainAhead` (`board/main-ahead.ts:21`); prune's ancestry or merged PR head |
| Phase held? | Local files (pack), local plus origin (board, take), session document, folder occupancy (`trees/find.ts:61,83`) |
| Phase or group finished? | Record tasks, prune's group rule (`prune.ts:66-73`), close-check's open phases, the "clean boundary" prose |
| PR state? | GitHub by branch (close-check), last 200 merged PRs (prune), PR document (board, lanes) |

**Failure handling differs.** `unsavedCodePaths` and `uncommittedCount` read a failed Git call as "none" (`push.ts:40-43`, `uncommitted.ts:41-44`). `hasUncommittedChanges` reads it as "yes". close-check blocks.

### 4. Reusable

- **Pure rules:** `closeVerdict`, `closeSentence`, `pruneCandidates`, `laneBranches`, `treeHolder`, `noteEdit`.
- **`pendingSpecDocs`** (`publish/snapshot.ts:91`): the one definition of "docs not on main", shared by publish and close-check.
- **`treeWork`** (`changes.ts:66`): ahead and edited counts, already sent to the board.
- **`addTree` with `catchUp`** (`acquire.ts:68-76`): safe fast-forward and divergence check; only new folders use it.
- **Crew's unsaved-edits notices** (`crew/left-work.ts:13-42`): wording ordinary sessions lack.
- **`pushBranch` with `SAVE`** (`push.ts:30,53`): 10 s limit, no prompts, no hooks.
- **`mirrorTake`, `mirrorRelease`** (`claims/remote-take.ts:41,61`): lease-based and exact to the holder.
- **Save attempts** (`save-attempt.ts`): recovery after a lost reply.

### 5. Risks for the spec

- **Automatic pushes.** Each push to a ready PR restarts CI (`execute.md:68`), yet board ticks already push there. `SAVE` also skips pre-push hooks.
- **Deleting the session document** removes the unsaved-work counts. Edits made after close-check are then invisible.
- **Automatic branch updates.** Never fast-forward a lane; others' commits then look like the worker's own (`merge-back.ts:86`).
- **Snapshots.** One on a branch before main has it makes the next publish skip earlier changes (`gotcha-snapshot-on-branch-not-on-main-becomes-the-base`).

**Other ledger lessons that apply** (`docs/specs/_ledger/`):
- `gotcha-remote-claims-never-read-as-done`
- `gotcha-claim-take-refuses-when-another-tree-holds-the-same-ticks`
- `gotcha-clean-check-across-worktrees-stats-every-file` (9.2 s in CRM)
- `gotcha-workspace-scan-skips-trees-with-no-commits-off-base`
- `gotcha-squash-merged-branch-is-not-an-ancestor`
- `gotcha-spec-ts-exits-0-on-refusal`
- `gotcha-execute-pack-predates-a-main-merge`
- `gotcha-execute-section-0-is-skipped-on-the-resume-path`
- `principle-fault-inject-a-gatherer-that-can-say-safe`

## Not verified

- The stale-folder and deleted-note cases come from reading code, not reproduction.
- I did not trace the Codex handoff files or check which of them still run.

# Report: unused-code-and-versions

## Unreached code and version coexistence (code at 2.97.31)

I wrote nothing and ran no tests. Paths start at `skills/spec/tools/` unless noted. Scans were static import graphs plus transcripts on this Mac only. Taras's Linux sessions were not visible.

### 1. What nothing runs

**The quick scan is mostly right. Corrected: 241 files, about 28,000 lines have no runtime path.** Five of those hold only types that live code needs. That leaves **236 files / 27,856 lines**.

### What the scan got wrong
- **12 of its 253 files are live.**
  - `reach.ts` parses `.ts` with the TSX loader and swallows errors. Six files fail that way, including `commands/crew/launch-control.ts`, `launch-session.ts`, `record/view.ts` and `pr/gh.ts`, so their imports vanish.
  - It also misses the spawn by path at `crew/coordinator-process.ts:116`.
  - `_ledger/gotcha-bun-scan-imports-needs-the-right-loader-and-no-shebang.md` already covers the loader trap.
- **It drops type-only imports.** 19 unreached files are imported for types by live code, so deleting them as they stand breaks `bun check`.
- **It misses script names in Markdown without a slash.** The one I found that matters is `planning-request.ts --receiver` in `skills/spec/native-review.md:7`.

### Attempts to prove it wrong
- **Dynamic imports:** I found no computed `import()` path in production code.
- **Hooks:** both hook files start only `hooks/spec-writes.ts`, `unsaved-work.ts` and `codex.ts`.
- **Startup asset check:** `runtime/codex/candidate.ts:17-65` refuses to start if a listed file is missing. I checked seven unreached names by grep and read the list; none is on it. It does require `native-review.md` and `installed-local-cycle.md`.
- **Transcripts, 45 days, 5,214 files:** no run by path of any of the 19 unreached files with their own `import.meta.main`, or of the unreached `*-entry.ts` files I searched for. The control worked: `codex.ts` showed 1,746 runs. The names appear only in other kinds of tool call.
- **Older installs:** each runs its own cached copy, so deleting from `main` cannot break them.

### Why it exists
- `b92f5c1f` (2.90.0, Dec 14, 1,552 files, +123,260) added most of it. `7d2aac49` (2.85.0) and `91d883eb` (2.86.0) added the rest that I sampled.
- `a66bca53` (2.93.0, Dec 15) then routed daily Codex commands to the shared workflow and deleted the alternate crew scheduler. The private request paths stayed.
- **Owner:** `codex-runtime-support`, status active. On the local board copy every phase is complete except 6 (1 of 6 tasks). Phase 6 says to "Retire superseded pilot assembly, fixtures, duplicated prompts and tests" (`phases/phase-6-compatibility-gates.md`).

### A. Safe to delete, once the types noted below are moved

| Group | Files / lines | Built in phases | Tests importing it directly (files / lines) |
|---|---|---|---|
| Codex board edits: `paired-*`, `board-*`, `field-*`, `card-*`, `question-*`, `pr-sync-*`, `join-*`, `plan-apply` | 53 / 6,928 | 2g–2i, 2p, 2u–2w | 40 / 3,545 |
| Codex execute, handoff, lane: `native-*`, `phase-*`, `lane-*`, `scoped-*`, `managed-request` | 37 / 4,437 | 2k–2t | 9 / 1,123 |
| Codex review: `review-*`, `author-*`, `managed-review*` | 30 / 3,588 | 3o, 4h, 4i, 4k | 9 / 1,382 |
| Codex planning and ideas: `planning-*`, `idea-*`, `prep-*`, `claude-findings-*` | 25 / 3,327 | 4a, 4e–4g, 4j, 4l | 13 / 1,388 |
| Codex other: controllers, `held-*`, `writer-relocation` | 8 / 559 | 2d, 3a, 3l | 6 / 638 |
| Claude `paired-*`, `active-*`, `managed-*`, `handoff-authority*`, `numbered-*` | 30 / 3,537 | 2d, 2k–2s | 17 / 2,005 |
| Claude `review-*` | 6 / 499 | 4h, 4i | 1 / 95 |
| `launch/`: private, numbered, held, `interactive-request*` | 22 / 2,675 | 3, 3a, 3k–3p | 9 / 858 |
| `commands/managed-{join,tidy*}`, `phase-send`, `handoff-release`, `release-check`; `publish/managed-lane*`; `hooks/managed-feedback*`; `page/managed`; `plan/file-creation`; small leftovers | 25 / 2,306 | 2g, 2m–2t, 4c | 14 / 1,111 |

Phase mapping comes from phase titles and the spec's code map, not a commit per file. 11 of these files are also in C.

**Types to move first (14 files):**
- `runtime/claude/`: `paired-entry`, `paired-handoff`, `paired-confirm`, `paired-progress-entry`, `active-handoff-readers`, `handoff-authority-question`
- `runtime/codex/`: `native-pickup`, `phase-pickup`, `review-launch`, `planning-evidence`, `managed-review-result`, `paired-fields`
- `launch/`: `interactive-request-host`, `selected-menu`

**Tests and fixtures:**
- 103 test files (10,372 lines) import this code directly. Including helpers it is 195 files (26,834 lines).
- Helpers used only by those 195 tests: 390 files / 52,727 lines, of which 279 / 40,189 touch unreached code themselves.
- **These are upper bounds.** Many tests also cover live code and need reading one by one. Test groups overlap, so don't add them.

**Docs:**
- `skills/spec/native-review.md` (58 lines) and the private passages in `create.md:9`, `SKILL.md:265`, `native-entry.md:197`.
- In `codex-runtime-support`: `technical.md:66-104` and code-map rows 3o, 4h, 2q, 3m and the line 246–250 entries.

### B. Kept alive by something
- **By the coordinator and crew commands (the 12):** `commands/crew/{coordinator-main,coordinator-signals,scheduled-tick,monitor-batch,targeted-launch,launch-control,launch-admission,replaceable-rows}`, `crew/{coordinator,monitor-status}`, `runtime/codex/scheduled-crew`, `pr/gh-records`.
- **By types only (5 files, 147 lines):** `core/result.ts`, `core/env.ts`, `board/inputs.ts`, `runtime/worker-readings.ts`, `crew/worker-observation.ts`. The first four have many live importers.

### C. Unsure
- **PR hold and close-out, 11 files, about 1,170 lines (inside the table):** `launch/{held-record,held-pr-reader,private-pr,interactive-merge,interactive-hold,pr-policy,pr-inspection}`, `runtime/codex/held-{status,controller}`, `runtime/claude/held-status{,-entry}`. Phase 6 still has an open task for "interactive and authorized unattended PR handling" and says to reuse 2.90.0 automation. It names no files. The spec's owner can settle it.
- **`native-review.md:7`:** only `planning-review-receiver.ts:100-107`, itself unreached, prints that command, and line 3 says the public entry leaves it disconnected. I read it as dead. A check of Taras's transcripts would settle it.
- **`installed-local-cycle.md` (54 lines):** still linked from `native-entry.md:189`. It needs a decision on the pilot.
- **Outside the count:** the `--legacy-project` branch of `codex.ts` is reachable but appeared in 3 Codex sessions since Dec 15, last on Dec 16. A second scan without that branch would show what else falls.

### 2. How versions coexist, and past storage changes

### Today
- A session keeps the tool paths it loaded. Reloading is not enough: `/spec` must run again (`live-board/ledger/gotcha-old-plugin-sessions-only-break-on-joined-specs.md`).
- **Mixing is normal.** In the last 7 days 217 sessions called a versioned tool path, 32 of them more than one version. December 21 had 10 versions in use, from 2.70.3 to 2.97.23. December 22 had 8.
- **Claude** keeps about 90 cached versions, with `.in_use` markers on folders as old as 2.42.0. **Codex** has 21 and drops some: 2.97.23, used in Codex sessions on Dec 21–22, is gone from its cache.
- Anton's recorded rules: a fresh session is the recovery when an update breaks old paths (`decision-use-native-updates.md`). Mixed Claude/Codex use needs compatible versions and one restart of older sessions (`decision-compatible-writers.md`).

### Each safety measure

| Measure | How | Result |
|---|---|---|
| Record layout | 1 (2.52.1), 2 (2.54.0), 4 (by 2.57.0), 5 (2.94.0). Higher means refuse (`record/write.ts:45`, `read.ts:52`) | Worked: older versions stop with a clear message. It stops reads too |
| Layout 5 | New code reads 5 with `planRevisions:1` as 4 (`record/view.ts:60`) | Locks out everything before 2.94.0 for the whole project. CRM moved on Dec 17 (`89b89a0695`) |
| Writer floor | If `writer-floor.json` exists, legacy writers refuse (`runtime/writer-protection.ts:10`). First in 2.74.0 | Only binds versions that know it. An older detached cleanup removed a merged worktree despite it (`gotcha-old-readers-ignore-runtime-claims.md`) |
| Claim version field | `schemaVersion` on any claim makes legacy writers refuse (`runtime/legacy-writer.ts:35`) | 2.51.0 ignores it and can judge a Codex claim closed (same gotcha) |
| Reservations | Still `schemaVersion:1`, strict keys and exact bytes (`reservations-document.ts:33-94`) | One new row-level key makes older versions reject the whole file |
| Capacity lock | A permanent `fifo-v1` marker sits where old versions create their lock. New code uses a second lock (`capacity-lock.ts:15-37`, 2.97.22) | Best precedent: old versions can finish and release but not start. Tested against the real older allocator (`overseers-never-stall/research/phase-5/2026-12-20-5.1-results.md:23`). The marker must never be erased to roll back (`decision-admission-fence.md`) |
| Run witness | File identity, so an older writer restoring identical text is rejected (`decision-run-witness.md`) | In use |
| Cache folders | Layout in the folder name | Versions never mix |
| Frozen fixtures | Real old readers: 7 modules from 2.51.0, 5 from 2.96.0, hash-checked | Found real hazards. Not a full old install: shared helpers are live imports, so a helper change can alter "old" behavior (both READMEs) |

### Incidents
1. **Dec 21, CRM, layout 5.** A session open since Dec 9 on 2.70.3 was refused with "this plugin is older than the board's layout". It switched to 2.97.9 by path a minute later. At 21:27 UTC it also called 2.93.1 and was refused again in its close check. Nothing lost that I saw. The layout had changed four days earlier.
2. **Dec 12, paired upgrade.** Replacing both plugins left the old writer record refusing pickup. 2.86.0 added a confirmed rebind (`codex-runtime-support/research/phase-2d/2026-12-12-release-2.86.0.md`). That day 17 Claude sessions show the floor refusal. The samples I read were in that spec's own worktrees.
3. **Dec 21–22, "Automatic starts are off".** Seen in 10 Codex sessions (some are copied history) and one CRM Claude tick. A coordinator from another version causes this message (`coordinator-process.ts:25,106-111`), but so do about ten other failures in `coordinator-start.ts:25-43`, all with the same text. **I did not establish the cause.**
4. **Dec 17, 2.93.6 (`49438a99`).** Overseer startup in mixed checkouts had to be restored by tolerating historical notes that strict validation rejected.

### What an older running session does

| The store | Result |
|---|---|
| **Disappears:** reservations | Read as "no workers", silently (`machine-participants.ts:49,54`) |
| Disappears: slot queue | Read as empty, silently (`slot-store.ts:32`) |
| Disappears: board ref | Read as "no board" (`record/read.ts:30`). Plan writes are refused only if `progress.md` carries the board banner (`plan/read-plans.ts:57`) |
| Disappears: `crew-members.json` with `.current` left | Enrollment refused (`machine-index.ts:153`) |
| **Stays behind** (new versions stop updating it) | I found no check that detects this. Precedent: sessions before 2.53 read a frozen `progress.md`, and their ticks never reached the board |
| **Changes:** board layout | Clear refusal |
| Changes: reservations, queue, membership | Refused as unverified or unavailable, without naming a version |

**The dangerous cases are a store that vanishes or goes stale. Both look like valid, empty or current data to older code. A changed store fails closed.**

These readings are from current code. I did not run older releases against a missing store.

