# Technical — the hub, the adapter and the sync

Paths start at `skills/spec/tools/` unless noted. Facts come from `research/` (waves 1 and 2, code at 2.97.31). Check them against the code when a phase starts.

## 1. The hub

**File:** `~/.spec-driven/hub.sqlite`, next to today's `crew/` folder (`crew/machine-index.ts:16`). `SPEC_HUB` overrides it, for tests only.

**One module opens it:** `hub/open.ts`. Nothing else imports `bun:sqlite`. A boundary test enforces that.

| Setting | Value | Reason |
|---|---|---|
| `journal_mode` | `WAL` | Readers never block writers |
| `busy_timeout` | 5000 | Bun's default is 0 |
| `synchronous` | `FULL` | Unsent changes can't be rebuilt |
| Writes | `BEGIN IMMEDIATE` | A plain transaction failed 176 of 450 times under load |
| Close | `close(true)` | An open handle at exit can block others |
| `sqlite_version()` | 3.51.3 or later, or 3.50.7, or 3.44.6 | Older ones can corrupt a WAL file. Refuse to write and name the Bun version to install |

No Git, host or network call happens inside a transaction. Queries name their columns, never `SELECT *`.

### Tables

```sql
meta      (key TEXT PRIMARY KEY, value TEXT)            -- hub_id, schema, min_writer
projects  (id TEXT PRIMARY KEY, remote TEXT, main_tip TEXT, record_tip TEXT, fetched_at INTEGER)
clones    (common_dir TEXT PRIMARY KEY, project TEXT, main_dir TEXT)
sessions  (id TEXT PRIMARY KEY, host TEXT, project TEXT, cwd TEXT, spec TEXT, phase TEXT, mode TEXT,
           person TEXT, machine TEXT, seen_at INTEGER, told_seq INTEGER)
runs      (id TEXT PRIMARY KEY, project TEXT, spec TEXT, overseer TEXT, state TEXT,
           workers INTEGER, babysitters INTEGER, started_at INTEGER)
workers   (id TEXT PRIMARY KEY, project TEXT, run TEXT, host TEXT, session TEXT, spec TEXT,
           target TEXT, cwd TEXT, branch TEXT, state TEXT, place INTEGER,
           launched_at INTEGER, ended_at INTEGER, ended_why TEXT)
place_queue (position INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT, run TEXT, spec TEXT, target TEXT, offered_until INTEGER)
claims    (project TEXT, spec TEXT, phase TEXT, session TEXT, person TEXT, machine TEXT,
           cwd TEXT, branch TEXT, taken_at INTEGER, PRIMARY KEY (project, spec, phase))
documents (project TEXT, path TEXT, version TEXT, body TEXT, PRIMARY KEY (project, path))
unsent    (id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT, kind TEXT, target TEXT, body TEXT,
           made_at INTEGER, sent_as TEXT, last_error TEXT)
events    (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, project TEXT, spec TEXT, phase TEXT,
           kind TEXT, person TEXT, session TEXT, text TEXT)
turns     (name TEXT PRIMARY KEY, holder TEXT, until INTEGER)

CREATE UNIQUE INDEX one_worker_per_target ON workers (project, spec, target) WHERE state <> 'ended';
CREATE UNIQUE INDEX one_worker_per_folder ON workers (cwd) WHERE state <> 'ended' AND cwd IS NOT NULL;
```

The final columns are settled in the phase that first uses each table. Three rules hold throughout.

1. **A change writes its state, its event and its unsent row in one transaction.** `hub/change.ts` offers the only way to write, so none can be forgotten.
2. **`documents` mirrors the board record.** Paths and bodies are the ones on `refs/spec-board/record`. Domain code reads them through the readers it has today (`plan/docs/`, `cards/`, `questions/`).
3. **The database enforces what must never happen:** two workers on one target, two in one folder. The limit of six places is counted in the same transaction that takes one.

**Project identity:** the normalized `origin` address. Two clones of one project share its rows. A repository without an origin uses its common directory. `hub/project-id.ts` decides this once per process.

**Schema changes** only add tables and columns. `min_writer` stops versions that would write wrongly. A version below it refuses with `This session runs an older plugin. Restart it to continue.`

**Rebuild** (`hub/rebuild.ts`): `quick_check` fails or the file won't open → move it to `hub.damaged-<time>.sqlite`, create a new one with a new `hub_id`, load documents and claims from the remote and workers from the host lists. A session whose `told_seq` belongs to another `hub_id` gets a full reload instead of a list of events.

### Waiting

`hub/wait.ts` keeps one connection and reads `max(seq)` every 200 ms. It returns the events after a given number that match a filter (project, specs, workers). Reading costs about 14 µs. All waits use it: `crew wait`, `pr wait`, the coordinator and the board page.

The hub only knows what someone wrote. While a wait or the coordinator runs, it also asks the adapter for changes (section 2) and writes them as events. That is how a crash gets noticed.

## 2. The worker adapter

`runtime/worker-host.ts` replaces `CrewHost`, `CrewRuntime`, `WorkerReaders` and the ambient "no host bound means Claude" (`runtime/crew-host.ts:34-79`, about 40 branches).

```ts
export interface WorkerHost {
  readonly name: "claude" | "codex";
  start(request: StartRequest): Promise<Started | StartUncertain>;
  list(): Promise<Result<WorkerFacts[]>>;           // a failed read is never an empty list
  message(session: string, text: string): Promise<Sent | SendUncertain>;
  stop(session: string): Promise<Result<void>>;
  changes(sessions: string[], wake: () => void): () => void;
}
```

| Action | Claude | Codex |
|---|---|---|
| start | `claude --bg …`, id read from its output | `thread/start` and `turn/start`, first input read back |
| list | `~/.claude/jobs`, `~/.claude/sessions` and the process table, damage limited to one job (`runtime/claude/workers.ts:56`) | `thread/read` and turns, 5 s limit per thread, in parallel |
| message | An event addressed to the session, delivered by its hook (section 4). An ended background session is reopened with `claude --bg --resume` | `turn/steer`, or `thread/resume` and `turn/start` |
| stop | `claude stop`, `claude rm`, results checked | Interrupt, end background terminals, prove it |
| changes | Compare `list()` every 2 s for the watched sessions | `thread/status/changed`, and compare after a reconnect |

- **An uncertain send is never repeated.** It is looked up by identity first (`crew/lost-reply.ts`, input digest for Codex).
- **`livenessOf` (`runtime/liveness.ts`) is the only judge** of running, ended or unknown. Everything in wave 1's list of 11 other answers calls it or is deleted.
- Hosts are chosen from the worker's row, so a Claude overseer can also close a Codex worker.

## 3. The sync

`sync/project-sync.ts` does one round for one project. The caller must hold that project's turn (`turns`, 30 s, renewed while running). `crew wait`, `pr wait`, the coordinator, the board page and any command that finds the last fetch older than 15 s try to take the turn. If someone else has it, they read the hub.

One round:

1. **Fetch once:** record ref, claim refs, main, and the feature branches of open specs on this machine.
2. **Apply:** changed documents and claims replace the hub's rows. Each difference becomes an event in the same transaction, with the person who made it.
3. **Send** what is in `unsent`: the board record with compare-and-swap (`core/land-on-ref.ts`), then branches, then saved edits. At most one push every 10 s per project. A claim doesn't wait for the round.
4. **After a push without an answer,** read the remote before trying again (today's evidence check in `record/replay.ts:77`).
5. **Main folder:** fast-forward when no changed file has a local edit, or the local content equals main's. Otherwise leave it and write one event that names the files.

A document changed on both sides: the change is planned again on the newer version, as today. If it no longer applies, the person's session is told and the change is dropped, not retried forever.

Heartbeats leave the shared record. `sessions` in the hub holds them, and the record gets a session document only when work starts, stops or its unsaved counts change.

**Taking a phase:** push the claim ref create-only, then write the hub. No answer from the remote → nothing taken. Releasing: delete the ref, then the row. Claims whose worker or session has ended are released by the sync, including claims with no local copy.

## 4. Telling sessions

| Moment | Claude | Codex |
|---|---|---|
| Working | `PostToolBatch` hook | `PostToolUse` hook |
| Next prompt | `UserPromptSubmit` | `UserPromptSubmit` |
| Reopened | `SessionStart` with `resume` | `SessionStart` |
| Waiting | the wait ends | the wait ends |

- One script, `hooks/hub-news.ts`, reads events after the session's `told_seq` that concern its spec, the specs it needs, its claims, or messages to it. It prints at most five lines of plain facts, then moves `told_seq`.
- It does nothing inside a helper agent (`agent_id` set).
- A session that never used `/spec` has no row in `sessions`. On Claude the hook is registered by the skill, so such a session pays nothing. `SessionStart` is registered by the plugin, because skill hooks are lost when a session is reopened. On Codex the existing `PostToolUse` process is reused.
- It replaces `hooks/plan-changed.ts`, the Codex plan notice and the temp-folder memory.

## 5. Handing over and saved edits

- **Commits:** a change of the branch tip makes an unsent row. The sync pushes it with today's limits (`publish/push.ts`, no prompts, no hooks). When the PR is ready for review, pushes wait for the task or chunk to end, so CI doesn't restart on every commit.
- **Saved edits:** when a claimed folder has uncommitted changes and its session has been quiet for 10 minutes, ended or closed, build a commit of the folder's state with a private index (`GIT_INDEX_FILE`, `git add -A`, `git commit-tree`). Push it to `refs/spec-saved/<spec>/<phase>`. Branch, index and files stay untouched. Ignored files are never included. Files that look like secrets (`.env*`, keys) are left out and named.
- **Picking up:** `trees place` fetches the branch also for a folder that exists, and fast-forwards it when it is clean and behind. The pack shows the last person, time, tasks, note, questions and saved edits. Restoring applies the saved commit to the clean folder, or to a separate folder when it conflicts.
- A saved-edits ref is deleted when the edits were committed, restored or the phase is done.

## 6. Closing

`spec.ts finish <spec>` replaces `close-check`, `session end`, claim release and prune as separate steps an agent has to remember. The agent still writes the prose: note, lessons, documents. The command does and checks the rest, in this order:

1. The phase's tasks, status and spec status agree.
2. A hand-off note exists, or the phase is done with nothing open.
3. Spec documents are committed and on main, deleted ones too. Journals that name this spec in `specs:` are committed and published.
4. Documents and board agree (the doctor has no errors).
5. Commits are on the remote, and nothing of this spec is unsent.
6. The claim is released, the session is closed, and finished folders and branches are removed. The session's own folder is removed by the sync once the session is gone.

It prints every open point at once, then the one sentence. The sentence states only what was checked.

## 7. Rules and the simulator

Rules are plain functions: state and a fact in, new state and actions out. No Git, files, processes, clock or random ids inside. They live with their domain: `crew/rules/places.ts`, `crew/rules/worker-life.ts`, `claims/rules.ts`, `sync/rules.ts`.

`tests/simulator/` runs them with `fast-check`: random orders of launch, lost reply, crash, finish, question, claim, two machines, late sync, restart. After every step it checks:

- never two live workers on one target or in one folder, never more than six on the machine
- a worker that ended gives its place back, and a waiting crew with work gets it
- a crew with ready work and a free place never stays idle
- a question holds only its own phase and what needs it
- a phase never belongs to two people after both machines synced
- every change is told to every session it concerns, at least once
- nothing unsent disappears

The same steps also run against the real hub in a temporary file, so rules and tables can't drift apart. The whole run takes a few seconds inside `verify`. A failure prints its seed and shortest steps, and becomes a named case.

## 8. Moving to a new version

A release that moves a store does this once per clone, inside one transaction for the hub part:

1. Take today's exclusive writer lock, so nothing is mid-write.
2. Import the old files. A row that can't be read is reported and left out, never guessed.
3. Write `writer-floor.json`, which makes versions from 2.74.0 refuse to write. When the board changes, raise the record `layout` too.
4. Move the old files to `spec-board/moved-to-hub/`, so no old reader takes them for current data. A later release deletes that folder.
5. Print: `Moved to the hub. Restart the other open sessions.`

If a step fails, the old files stay in use and the next command tries again. New code doesn't read the floor file.

The release note says the same. Taras restarts his sessions after updating.

## 9. What goes away

| Phase | Deleted |
|---|---|
| 1 | Unused production files, their tests, helpers and docs |
| 2 | `CrewHost`, `CrewRuntime`, `WorkerReaders`, `jobInventory`, `endedJob`, `sessionPresence`, `observeWorker`, `job-signals.ts`, `wait-signals.ts` |
| 5 | `reservations.json`, `crew-rows-*`, `slot-queue.json`, capacity locks, `crew-members.json`, `crew-machine.json`, launch and pickup receipts, `launch-released`, run witnesses, the tables inside run files, and the recovery code for each |
| 7 | `spec-board/base` and `record` copies, `crew-wait`'s own remote reads, the board page's own sync |
| 8 | `claims/*.json` with their takeover and release receipts, `outbox/`, `flush.lock`, `handoff-intents/`, workspace lease files, offline claims, `record sync`, `sync-main` |
| 9 | `plan-changed.ts`, `plan-version.ts` memory, "tell the overseer" texts |
| 11 | `close-check`, `session end` and the prune call as separate steps |
| 12 | Codex copies of shared features |

## 10. Known limits

- **Codex sandbox:** a default sandbox can't write `~/.spec-driven`, `.git` or reach the network. The hub refuses with the text in `design.md`. Never widen permissions ourselves.
- **Linux:** Taras works there. SQLite is Bun's own copy. Locks, the process table and file rights are checked by the hub's tests in CI, which runs on Linux.
- **Clocks differ between machines.** Order across machines comes from the remote's history, never from times.
- **Synced and network folders** are not supported for the hub.
