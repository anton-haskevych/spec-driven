# Technical — the hub, the adapter and the sync

Paths start at `skills/spec/tools/` unless noted. Facts come from `research/` (waves 1 and 2, code at 2.97.31). Check them against the code when a phase starts.

**Four words.** The *hub* is the SQLite file on this machine. The *record* is the shared board on the remote ref. The *board* is what people see, computed from both. A *slot* is one of the six worker places (`trees place` puts a session in a folder and has nothing to do with it).

## 1. The hub

**File:** `~/.spec-driven/hub.sqlite`, next to today's `crew/` folder (`crew/machine-index.ts:16`). `SPEC_HUB` names another folder. Tools from a source checkout have one per checkout in the temporary folder (`core/from-source.ts`).

**One module opens it:** `hub/open.ts`. Nothing else imports `bun:sqlite`.

| Setting | Value | Reason |
|---|---|---|
| `journal_mode` | `WAL` | Readers never block writers |
| `busy_timeout` | 5000 | Bun's default is 0 |
| `synchronous` | `FULL` | Unsent changes can't be rebuilt |
| Writes | `BEGIN IMMEDIATE` | A plain transaction failed 176 of 450 times under load |
| Close | `close(true)` | Fails loudly when a statement was left open |
| `sqlite_version()` | 3.51.3 or later, or 3.50.7, or 3.44.6 | Older ones can corrupt a WAL file. Refuse, and say what to update: Bun on Linux, macOS on a Mac, where SQLite comes with the system |

No Git, host or network call happens inside a transaction. Queries name their columns, never `SELECT *`.

### Who may import whom

| Code | May import | Never reaches |
|---|---|---|
| `hub/` | `core/` types and small helpers. The origin address and folder are passed in | Any domain folder, Git, a host |
| Rules: `rules/`, `rules.ts`, `*-rules.ts` | Types, other rules, helpers without effects | Files, Git, processes, the bound host. Clock and random ids are passed in |
| Stores (`crew/crew-store.ts`, `crew/run-notes.ts`, `claims/claim-store.ts`) | `hub/`, rules | A host, the remote |
| `runtime/{claude,codex}/worker-host.ts` | Host transport | `hub/`, `crew/`, `claims/` |
| `sync/` | `hub/`, stores, rules, the Git ports. Plan and card planners and the PR observer are passed in | A host adapter, `commands/` |
| Work that combines them: the rest of `crew/`, `claims/`, `close/`, `trees/`, `sessions/`, `plan/`, `board/` | All of the above, hosts only through `WorkerHost` | `commands/`, `hooks/` |
| `commands/`, `hooks/` | Everything | |

`tests/runtime-boundaries.test.ts` checks it with `importScanner.reaches`, which it already uses, so a helper can't hide a forbidden import. Today it covers only `claims`, `board`, `trees`, `crew` and `runtime/*.ts`. `claims/rules.ts` fails the rules row today: it reads the bound host and reaches files through `claims/remote-payload.ts`. Phase 2 fixes that.

### Tables

```sql
meta      (key TEXT PRIMARY KEY, value TEXT)            -- hub_id, min_writer. The schema number is PRAGMA user_version
projects  (id TEXT PRIMARY KEY, remote TEXT, main_tip TEXT, record_tip TEXT, fetched_at INTEGER)
clones    (common_dir TEXT PRIMARY KEY, project TEXT, main_dir TEXT)
moves     (common_dir TEXT, move TEXT, at INTEGER, news TEXT, PRIMARY KEY (common_dir, move))     -- section 8, written with the imported rows
phase_folders (project TEXT, spec TEXT, phase TEXT, folder TEXT, session TEXT, person TEXT, host TEXT, released INTEGER, lost TEXT, asked_at INTEGER,
           late_since INTEGER, done_at INTEGER, copy TEXT, told TEXT, restored TEXT, PRIMARY KEY (project, spec, phase, folder))   -- section 5
listeners (id TEXT PRIMARY KEY, project TEXT, spec TEXT, phase TEXT, heard TEXT, stamp TEXT, told_hub TEXT, told_seq INTEGER,
           seen_at INTEGER)                                       -- who follows a spec, and what it last heard (section 4)
runs      (id TEXT PRIMARY KEY, project TEXT, common_dir TEXT, spec TEXT, overseer TEXT, runner TEXT, state TEXT,
           workers INTEGER, babysitters INTEGER, started_at INTEGER, finished_at INTEGER)   -- the clone it works in, and whose work it takes
workers   (id TEXT PRIMARY KEY, project TEXT, run TEXT, host TEXT, kind TEXT, spec TEXT, target TEXT, title TEXT, made_at INTEGER,
           state TEXT NOT NULL CHECK (state IN ('starting','uncertain','started','ended','released','withdrawn')),
           slot INTEGER CHECK (slot BETWEEN 1 AND 6), cwd TEXT, branch TEXT, launch TEXT, sender TEXT, sent_at INTEGER, thread TEXT,
           digest TEXT, session TEXT, turn TEXT, entered_at INTEGER, claimed_at INTEGER, message TEXT, shutdown TEXT,
           left_at INTEGER, left_why TEXT, closing TEXT, astray INTEGER)   -- one column per field of `Worker` (crew/rules/crews.ts)
slot_queue (position INTEGER PRIMARY KEY, run TEXT UNIQUE, target TEXT, offered_until INTEGER)
run_notes (run TEXT PRIMARY KEY, seen TEXT, told TEXT, plan TEXT)          -- what a tick saw, what the overseer heard, which plan was read
crew_questions (run TEXT, number INTEGER, spec TEXT, phase TEXT, text TEXT, asked_at INTEGER, answer TEXT, answered_at INTEGER,
           PRIMARY KEY (run, number))                                    -- only questions that are on no board
claims    (project TEXT, spec TEXT, phase TEXT, session TEXT, person TEXT, machine TEXT,
           cwd TEXT, branch TEXT, taken_at INTEGER, remote_sha TEXT, PRIMARY KEY (project, spec, phase))
documents (project TEXT, path TEXT, version TEXT, body TEXT, PRIMARY KEY (project, path))
unsent    (id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT, common_dir TEXT, kind TEXT, args TEXT,
           actor TEXT, made_at INTEGER, marker TEXT, judged_tip TEXT, last_error TEXT)   -- board changes only. marker: finds it on the remote. judged_tip: the board it waits for to move
claim_attempts (project TEXT, spec TEXT, phase TEXT, sha TEXT, session TEXT, body TEXT, wanted INTEGER, sender TEXT, made_at INTEGER,
           PRIMARY KEY (project, spec, phase, sha))      -- a claim's commit before its push was answered
publications (common_dir TEXT, branch TEXT, key TEXT, sender TEXT, progress TEXT, at INTEGER, PRIMARY KEY (common_dir, branch))   -- how far publishing documents got. sender: the process at it, at: its last write
events    (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, project TEXT, spec TEXT, phase TEXT,
           kind TEXT, person TEXT, by_session TEXT, to_session TEXT, text TEXT, told_at INTEGER)   -- told_at: its session read a change-dropped
leases    (name TEXT PRIMARY KEY, holder TEXT, epoch INTEGER, until INTEGER)
pulls     (project TEXT, number INTEGER, head TEXT, state TEXT, review TEXT, seen_at INTEGER,
           PRIMARY KEY (project, number))                -- last seen on GitHub
folders   (path TEXT PRIMARY KEY, common_dir TEXT, head TEXT, main TEXT, merge_base TEXT, committed TEXT, edited TEXT, edited_specs TEXT,
           checked_at INTEGER, busy INTEGER)              -- what each folder of a clone holds beside main
main_documents (project TEXT, path TEXT, body TEXT, PRIMARY KEY (project, path))   -- of the commit in synced.docs_tip

CREATE UNIQUE INDEX one_worker_per_target ON workers (project, spec, kind, target) WHERE state IN ('starting','uncertain','started');
CREATE UNIQUE INDEX one_worker_per_folder ON workers (cwd) WHERE state IN ('starting','uncertain','started') AND cwd IS NOT NULL;
CREATE UNIQUE INDEX one_worker_per_slot   ON workers (slot) WHERE state IN ('starting','uncertain','started') AND slot IS NOT NULL;
CREATE UNIQUE INDEX one_open_run ON runs (common_dir, coalesce(spec, '')) WHERE state <> 'finished';
```

The final columns are settled in the phase that first uses each table. These rules hold throughout.

1. **There are two ways to write, both in `hub/change.ts`.** `change` is for facts that people or sessions care about: state, event and unsent row in one transaction, refused when it changed something without an event. An edit nobody has to hear about says `events: "bookkeeping"`. The function it is given is synchronous. `bookkeeping` is a typed list of named operations without one (`renewLease`, `markFetched`, `recordAttempt`, `setMoveStage`, `advanceTold`, `pruneEvents`). Each phase adds its own names. Both check `min_writer` inside the transaction, so a process that was already running when it rose stops too.
2. **`documents` holds only what the remote confirmed.** A local change is an operation in `unsent` (command, arguments, actor, as `record/outbox.ts` stores today). What people see is one function, `withUnsent(confirmed, unsent, planners, validate)` in `record/with-unsent.ts`. A row leaves `unsent` in the transaction that stores the version containing it, found by its marker (section 3).
3. **The database enforces what must never happen:** two workers on one target, in one folder or on one slot. Babysitters have no slot. A start also counts live execute workers, so a seventh is refused even if one has no slot (section 8).
4. **A claim owns "who works on this phase".** `workers.target` says what was launched, `listeners.spec` what a session wants news about. Neither is read to answer who holds a phase.
5. **`workers.state` is the launch lifecycle, not liveness.** Three states occupy: `starting`, `uncertain`, `started`. Three have left: `ended`, only from a proof `livenessOf` returned. `released`, when an open session gives its phase back. `withdrawn`, when nothing was sent or the start was refused. Ordinary sessions that take a phase have a row as well, as today (`crew/independent.ts`), with no run. A session that gave its phase back stays open, so nothing gives it its place back by itself.
6. **A worker that left can come back.** Before it is messaged or resumed it takes slot, target and folder again in one transaction, together with the save that says a message is on its way (`wokenUp`). It is refused when one is taken, or while its claim is being released. A worker resumed by hand is noticed by the 2 s check, which also covers workers that left in the last hour, and starts that arrived after they were given up. It gets its row back when everything is free. Otherwise its row is marked `astray`: the overseer is told, and nothing new starts in that folder.
   **One message at a time.** `message` holds what finds it again, for a worker that ended and for one that runs, and nothing closes a worker before it is settled. A message that may wake a worker (`resume`) needs a running crew. One that only a running turn takes needs its overseer. That a worker runs proves the arrival only when the message woke it.
   **An end is saved with what was found** (`closing`: end commit, own commits, done tasks). Otherwise another tick starts the phase again before its tries are counted.
   **`crew-store.ts` saves only the fields that changed** and never claims. It reads them with the rows, for every project on the computer: a worker whose claim nobody read would look finished. A release of an ended session's claim takes a lease in the change that sees nobody in the place (`holdForRelease`), and every change reads those leases with the rows. The rules and the store read rows in the order they were made.
7. **Event kinds are typed** in `hub/event-kinds.ts`, and each consumer handles every kind, checked by the compiler. `text` is for people and never parsed. `unsent` stores its kind and arguments untyped, because their types and readers already live in `plan/plan-intents.ts` and `cards/intents.ts`.
8. **Events are kept for 14 days** and only say who did something and when. A place in them is a pair of `hub_id` and number. From another hub, or older than the oldest event, it names nobody any more, and nothing else is lost.
9. **Every table names in `schema.ts` where it comes back from** after damage: the remote, the sessions, or the damaged file. The compiler refuses a table without it. Tables marked with the damaged file are copied by `hub/replace.ts`.

**Project identity:** the normalized `origin` address. Two clones of one project share its rows. A repository without an origin uses its common directory. `hub/project-id.ts` decides this from the address and the folder.

**Schema changes** only add tables and columns. `min_writer` stops versions that would write wrongly. A version below it refuses with `This session runs an older plugin. Restart it to continue.`

**Rebuild** (`hub/replace.ts`)**.** We have never seen a damaged file, and killing 72 writers produced none, so this stays small.

- Only on proven damage: `SQLITE_CORRUPT`, `SQLITE_NOTADB` or a failed `quick_check`. A full disk, a refused permission or a sandbox is an error to show, never a reason to rebuild.
- The damaged file is not renamed, because another process may have it open. A new `hub-<n+1>.sqlite` with a new `hub_id` is created beside it, and every open takes the highest number. There is no lock file: the new file is created first, then the damaged one's write lock is taken where that still works, then the rows are copied, all in the new file's first transaction. Whoever opens an unfinished one completes it. A file written by a newer plugin is never replaced. A process that has the older one open stops with `The hub was replaced. Run this again.` after its next write or poll, and a write that landed in the old file in that moment is reported as not saved.
- `workers`, `runs`, `slot_queue`, `run_notes`, `crew_questions`, `moves` and `unsent` are copied from the damaged file as far as it can be read. Documents and claims come from the remote. Hosts only check the workers: they don't know a worker's run, slot or target. A running worker without a row is named, and nothing starts in its folder.
- Phase 3 delivers the replacement, the copying and the message. Each later phase marks its own tables.
- `listeners` is copied too, with the id of the old hub in `told_hub`. News waits until the board and the claims were read again, and then can't name who made a change.

### Waiting

Waits compare what they know with what is true now (`crew/wait-loop.ts`, `pr wait`, the board page). A cheap stamp of the hub says whether looking again is worth it. Nobody waits for single events.

The hub only knows what someone wrote. A crash writes nothing. So `crew wait` and the coordinator wait at most 2 s at a time and check in between: that lists the watched workers through the adapter, judges them with `livenessOf` and writes what changed as events.

**What a crew's wait compares** is its last look (`crew/last-look.ts`, saved by the tick as `run_notes.seen`): what each worker needed, what this computer knew, and what the remote had. What the crew started itself is no news. **The coordinator's turn is a lease** (`crew/coordinator-turn.ts`). While it is held, a wait ends only for what is left for the overseer. That includes a standstill (`crew/rules/standstill.ts`): nobody is out, nothing starts and nothing waits for a slot. It is named by the worker that left last, so each one is told once, whatever changes about what holds the work. When it runs out, the wait looks itself. So every command works without a coordinator.

## 2. The worker adapter

`runtime/worker-host.ts` replaces `CrewHost`, `CrewRuntime`, `WorkerReaders` and the ambient "no host bound means Claude" (`runtime/crew-host.ts:34-79`, about 40 branches).

```ts
export interface WorkerHost {
  readonly name: "claude" | "codex";
  // The gate checks, saves who the worker is and calls `issue`, all inside the caller's lock. When it gives a reason, nothing was sent.
  start(request: StartRequest, gate: SendGate<StartIdentity>): Promise<StartOutcome>;   // started, not-started, uncertain
  find(start: StartIdentity, launcherExited: boolean): Promise<StartLookup>;            // found, absent, unknown
  list(known: readonly KnownWorker[]): Promise<HostReading[]>;     // one per known worker, a failed read says so in its reading
  listNow?(): HostSnapshot;                                        // for a decision under a lock, only where the host can answer at once
  send(worker: KnownWorker, message: Message, gate: SendGate<SendAttempt>): Promise<SendOutcome>;  // delivered, not-delivered, uncertain
  findSend(worker: KnownWorker, attempt: SendAttempt): Promise<SendLookup>;
  stop(worker: KnownWorker): Promise<Result<true>>;
  lastWords(worker: KnownWorker): Promise<string | undefined>;
  endProof?(worker: KnownWorker): Promise<string | undefined>;     // taken after `session end`, given back as `assignment.shutdown`
  hint?(ids: readonly string[], wake: () => void): { ready: Promise<void>; close(): void };  // may shorten a wait, never needed
}
type SendGate<About> = (about: About, issue: () => void) => Promise<string | undefined>;
```

| Action | Claude | Codex |
|---|---|---|
| start | `claude --bg …`, id read from its output | `thread/start`, name it, then the gate with `turn/start`, first input read back. Everything before the gate is `not-started`, because an empty thread is no work |
| find | By title, folder and time (`startedJob`) | By the thread id the gate saved right before `turn/start`, checked with the input digest (`runtime/codex/worker-start.ts`). An empty thread alone doesn't prove that nothing was sent, so a slot is freed only with the launcher's `.unsent` mark as well |
| list | `~/.claude/jobs`, `~/.claude/sessions` and the process table, damage limited to one job (`runtime/claude/workers.ts:56`) | The threads it is asked for, because Codex can't say which are ours: `thread/read` and turns, 5 s limit per thread, in parallel |
| send | `claude --bg --resume <full session id>` without any flag, for an ended session that is still listed | `turn/steer`, or `thread/resume` and `turn/start` |
| stop | `claude stop`, `claude rm`, results checked | Interrupt, end background terminals, prove it. Closing an ended worker doesn't call it: nothing is left to stop, and a person may have resumed it |
| hint | None | `thread/status/changed` |

- **What `claude --bg --resume` does** (tried for real on December 22 with 2.1.357). A stopped session that is still listed wakes under its own id with its saved name, model and permissions. An idle one gets a **copy** under a new id and never sees the text. A short id or any flag makes a copy too. A removed session comes back without its name and permissions. So only an ended, listed worker is sent to this way. An id in the output that isn't the worker's own means a copy: it is stopped and removed, and the send counts as `NotDelivered` only when that is confirmed.
- **A question in Claude's own dialog** leaves the job file at `working`. Only the session file says `waitingFor`.
- **One answer to "what does this worker need?"** `needOf` (`crew/watched-workers.ts`) says nothing, a person, turn ended, ended or unknown. The wait, the coordinator and the tick use it. A live process that hangs counts as running.
- **A worker whose own start is uncertain is looked up before its first command writes** (`commands/crew/arriving-worker.ts`), and refused when that doesn't confirm it. Entered without its first turn it could never be proven to have ended.
- **A merge has one rule** (`crew/rules/merging.ts`), asked by `pr merge` in both apps: a crew's worker merges only as a babysitter, only the PR of its own branch, never on hold and never with `--now`. A person's request that said hold counts as well.
- **`not-started` gives the slot back at once.** Only `uncertain` keeps it until `find` answers.
- **`find` never says absent while the launcher may still run.** The crew says whether it has exited (`isGone` in `crew/actions/launch.ts`, asked about the row's `sender`). Until then a start that is not listed yet is unknown, so nobody starts it twice.
- **`StartRequest` holds plain values:** title, folder, prompt, optional skill file, permissions and brief file. The crew decides them in `crew/start-request.ts`. A host adds nothing of its own except the model and effort the person set for launches.
- **`KnownWorker` holds a plain `assignment`** (`knownWorker` in `crew/worker-ports.ts` builds it from the row): what the first message said, the folder and the saved shutdown. Without one only the thread itself can answer.
- **Closing reads the worker once more through its own host** and needs the same `lastTurn` that was judged (`crew/release-worker.ts`).
- **`listNow` returns a `HostSnapshot`** (done for Claude, `runtime/claude/snapshot.ts`): `of(id)` answers for any id, listed or not, `listed` holds every session the host has, and `incomplete` says that the list hides somebody. Capacity counts sessions no record names, so it needs the whole list. A damaged job takes one slot and stops nothing else.
- **The adapter returns `HostReading`:** a session id and what the host knows. Crew code adds the claim and builds the `WorkerFacts` that `livenessOf` takes. A host can't know a claim.
- **Telling a worker is not an adapter action.** `commands/crew/message-worker.ts` decides, behind `crew message` in both apps. An ended worker gets `send`, after the same claim, folder and slot checks on both hosts. A Claude worker that still has its session is told by the `SendMessage` line the command prints, because `send` can't reach it. An event addressed to a working one was rejected: its turn can end before the next hook, and the overseer would believe that it arrived.
- **A delivered send without a turn is proof**, so its receipt is settled at once. One that Codex only took is looked up by the next tick. A send that provably failed takes its receipt back, so the worker can be told again or closed.
- **An uncertain start or send is never repeated.** It is looked up first. An uncertain message keeps its worker from being closed.
- **The environment says who is calling** (`ownSession` in `sessions/own.ts`), for both apps, and nobody when it names both. `codex.ts` refuses everything without a known thread, asks the adapter whether that thread is a helper (`isHelper`) before a command that changes something, and hands the command to `runForSession`. Only `codex.ts`, `commands/crew/worker-hosts.ts` and `commands/writer-readiness.ts` import `runtime/codex/`, which a test checks by name.
- **A Codex session may miss Claude sessions**, because its commands run in a sandbox. So a claim whose Claude session isn't listed is unknown to it, never closed (`mayMissSessions`).
- **Codex's open threads are asked for only where a folder is given away or removed** (`openSessions` of its adapter, `trees/open-sessions.ts`), by both apps. Without an answer a Codex session removes nothing, and a Claude session goes by Claude's own list.
- **A run keeps its identity when it changes apps.** Its id is its row's, and a takeover changes only who directs it. Workers may run meanwhile.
- **An abandoned run of a Claude overseer is closed from either app**, because both read Claude's session list. Nobody can tell that a Codex Desktop overseer is gone, so its runs wait for a takeover.
- **`livenessOf` (`runtime/liveness.ts`) is the only judge** of running, ended or unknown. `runtime-boundaries.test.ts` fails when anything else reads the raw facts or calls a host. Everything in wave 1's list of 11 other answers calls it or is deleted.
- Hosts are chosen from the worker's row, so a Claude overseer can also close a Codex worker.

## 3. The sync

`sync/round.ts` does one round for one project. The caller must hold that project's lease (45 s, not renewed, because the three calls to the remote have limits that end sooner). One holder serves every clone of the project on this machine. The main folder is the exception: each waiting session moves its own clone's. `crew wait`, `pr wait`, the coordinator and the board page call `current()` in `sync/keep-current.ts`, which runs a round when the last one is older than 15 s (5 s for an open page) and nobody else is at it. From phase 7 commands do it too, without moving the main folder. A look that confirms an earlier one asks for a round that began after it, and nothing starts when there was none. A failed round is tried again after 60 s.

One round:

1. **Fetch once:** one `ls-remote --symref` for the record ref, claim refs, main and the branches open in this clone's folders, then one fetch by commit id of what is missing. Note the newest event number and the stored record tip before it starts. Refs that say what is on the remote move for the record and main only.
2. **Apply:** changed documents and claims replace the hub's confirmed rows, with their events in the same transaction. The record is already an ordered list with one commit per change. So the round walks the commits from the stored tip to the new one and writes one event for each, with its author and message. Comparing two tips can't say who did what. The documents are compared only for the wording (`plan/plan-diff.ts:34`).
   **PRs:** beside Git's half the round asks GitHub for the open PRs with their CI and the newest of all states, at most every 30 s for whoever waits and every two minutes for commands. `observePrs(runner, cwd, numbers)` from `pr/observe.ts` is for PRs in neither list. The answers are kept as GitHub gave them (`pulls.answer`), CI without an event. A PR it answers `unknown` for keeps its last state. GitHub's failure is kept apart (`synced.prs_problem`), so the board stays current without it. A new state, head or review is written to `pulls` with its event in one transaction, so a crew waiting on a held PR wakes on an approval, merge or close made on github.com. After the round, whoever ran it compares all PRs with their documents and writes the difference to the record (`plan/record-seen-prs.ts`), and through `unsent` from phase 8. When GitHub doesn't answer, the last state stays with its age and the rest of the round goes on. Merging still checks GitHub itself.
3. **Main folder:** `syncMain` with the tip already fetched (`publish/sync-main.ts:24`, its `pinned` argument). It also merges local commits that hold only spec documents, which are normal on main. Two cases are added: a local edit that equals main's version (`core/fast-forward.ts`, for everyone), and commits left by a squash merge: a commit with main's files and both parents, a fast-forward to it, then only the branch moves on to main, so a commit made in between is kept. Otherwise it leaves the folder, writes one event per reason and keeps the reason in `main_folders`. It takes a turn on the main folder (`workspaces/main-folder-turn.ts`), as publishing from it and `session register` do, because `publish/save.ts` expects the folder where it left it. A turn in use means next round.

**Sending is a process of its own** (`sync/sender-main.ts`, one per project, lease `send <project>`). A round only reads, or a slow push would make everybody's board old. The sender reads the remote, sends, waits 10 s and looks again, and ends when nothing is left. The first change leaves at once.

- **Whoever saves a change starts it** when nobody sends. Both are decided in the transaction that saves the row, and the sender leaves in the one that finds none. A killed sender counts as gone. Whoever looks at a project starts one when rows were left. After 30 failed tries, one a minute, it gives up until then.
- **A group is several commits in one push, one per change,** on top of the hub's stored tip. Each commit has the marker its row got when it was saved. Whoever stores a newer board removes the rows whose markers it finds, so after a push without an answer the next look says what landed. A board that is read as a whole is searched for the markers of waiting rows.
- **A tick's commit goes first,** pushed from the clone in its row. When that folder is gone, the tick is handed back.
- **What a server rule turns down** is no lost race. The rows stay, and the reason is kept.

**A read takes the board and what waits in one look** (`sharedRecord`), so a change that was just sent is never shown twice or as undone. **Whoever judges or changes the remote's board directly lets the saved changes go first** (`plan/send-first.ts`): plan revise, unjoin, prune.

**A claim is released only after its session's own changes left,** by `claim release` and for ended sessions alike. Otherwise the other person sees a free phase with undone tasks. If they can't leave, the claim stays. Rows that wait for a release hold don't count. Since 2.108.2 nobody waits for that: `closings` keeps what a closed session gives back, and the sender does it after the changes and commits (`sync/give-back.ts`). The next session on the same computer may take such a phase at once, because it sees the work already.

Three guards make a slow or sleeping round harmless. Each is checked inside the apply transaction.

- The lease still has this round's `epoch`. A holder that lost it writes nothing.
- The stored record tip is still the one noted in step 1. Then the walk starts there, an older tip is left alone, and a record that was replaced on the remote is read again as a whole. A command that wrote only walks forward.
- A claim with a claim event newer than the one noted in step 1 is skipped. Someone took or released it here meanwhile. The same rule holds for a command that slept between its push and the hub.

**Freshness has one time per part** (`synced.record_at`, `claims_at`, each PR's `seen_at`), set after the part was stored. Ticks and waits both read the hub, so a wait compares content only, and skips a part nobody has read yet.

**An outage wakes nobody.** The wait's heartbeat and the coordinator's status say since when the remote can't be read.

**Order is kept per document, not per project.** A tick whose commit isn't on the remote yet holds only later changes that touch one of its documents or need what it does. The stamp of the session isn't counted, because every change has one. The tick stores its commit when it is made, because `HEAD` has moved by the time the round runs. When that commit is no longer part of the branch, or the push is rejected, the session is told to tick again on the new commit. It never waits forever.

A document changed on both sides: the operation is planned again on the newer version, as today. If it no longer applies, the person and the session are told and it is dropped, not retried forever.

**A round only moves data.** Releasing claims of ended sessions (`crew/settle-ended.ts`) and removing finished folders (`trees/prune.ts`) are their own steps with their own rules. The same callers run them after a round.

**Publishing documents keeps its progress in `publications`,** not in `unsent`, because the sender can't go on with it. `publish/publications.ts` keeps it since phase 8. Its `reconcile` stays as the rule. A process that died, or wrote nothing for 30 minutes, gives its place up. The key no longer contains the folder's claims.

Heartbeats are to leave the shared record. Then the record gets a session document only when work starts, stops or its unsaved counts change.

**Release holds.** `ship-completed-phases` keeps the request, hold, contents and merge proof of a release on the board (its `ledger/decision-fit-the-hub.md`). These rules follow.

- **A hold counts only once the remote has it.** It is written straight to the remote like a claim, never through `unsent`. What a release contains is read from confirmed `documents` after a fresh fetch, never from `visibleDocuments`.
- **A claim is pushed first, then `release` is read from the remote, for every spec on the board.** Not only for one with an integration branch: recording the merge removes that branch before `crew continue` cuts the next, and a claim in between would skip the hold. `mayStart` (`crew/rules/release-hold.ts`) decides. It lets through the PR's sitter, phases in `finish`, claims from before the seal and phases that ship alone. Only when it refuses is the claim withdrawn, by its exact `remote_sha`. The release writes first and then reads the claims, so one side always sees the other. When `release` can't be read, no work starts and the text says `Don't know yet`.
- **Every push to an integration branch asks `mayPush` first,** the sync's own pushes included. It compares with `release.sealed.branch`, never with a name: after the first release the branch is `crew/<spec>-<sha>`, not `feat/<spec>`. Once sealed, only the PR's sitter moves that branch. Lane branches are not held.
- **A commit that has to wait is safe at once.** The sync pushes it to a ref of its own, `refs/spec-held/<spec>/<commit>`, and its row stays in `unsent` with its tick. `finish` and `close-check` count it as saved and name it, so a held release never keeps a session open. When the hold ends, a round sends it. If the branch was replaced meanwhile, its session is told, or its person when the session is gone. The ref is deleted once a later tick of the spec has the commit on a branch. The clone keeps the same ref, so it knows without asking which commits are safe. One that was given back keeps its ref until its session brought it to a branch.
- `specBranch.pushes` goes through the normal queue, so its entries are `unsent` rows. `release` never is.

**Taking a phase:** push the claim ref create-only, read `release` and ask `mayStart`, then write the hub. No answer → read the ref once more. Only when it isn't there does the text say `Nothing was taken`. If that read fails too, the text says `Don't know yet`. A take-over without an answer says so as well while its push can still arrive: undoing it then would leave whoever had the phase without a claim.

The attempt is in `claim_attempts` before the push, by the commit it pushes, so a process that dies after it leaves something to go by. The command judges its attempt while it lives, after that the sender does, and whoever changes the row first decides. A round never adopts a commit that is an attempt. One that nobody wants any more keeps its row, because a push can arrive late, and is then deleted by its exact id. A session that tries again and finds such a commit of its own replaces it by a new one. Releasing: delete the ref by its exact `remote_sha`, then the row. If the process dies between the two, the next round sees the claim on the remote and adopts it. It is released only like any other claim, below.

**When a claim ends without a release:** a claim of this machine is released when `livenessOf` proves its session ended and nothing is left behind: the folder is clean and its commits are on the remote. With work left it stays, shown as `stopped`, and no crew starts on it. The board, `claim list` and the crew's tick say what is left. For people without a crew this runs when they open a spec (`commands/crew/release-left.ts`). A person continues it (section 5), and a reopened session finds its claim again or is told who has it. The claim of a crew's own worker goes also with work left, because its crew starts the phase again in that folder and tells the next worker about the edits. A claim of another machine is never released by itself, because nobody here can tell a sleeping laptop from an ended session. It moves when a person continues that work (section 5).

## 4. Telling sessions

| Moment | Claude | Codex |
|---|---|---|
| Working | `PostToolBatch` hook | `PostToolUse` hook |
| Next prompt | `UserPromptSubmit` | `UserPromptSubmit` |
| Reopened | `SessionStart` with `resume` | `SessionStart` |
| Waiting | the wait ends | the wait ends |

- **A session's row in `listeners` keeps what it last heard:** the phases of its spec (needs, PR, a digest of each task's words and of each answer, how far it is), the phases it waits for, and who holds its phase. The hook compares that with the board as the remote confirmed it (`sessions/board-now.ts`), `sessions/news-rules.ts` words the differences, and the row is saved after they were printed. So a change that was planned again or dropped is never told, a long absence gives today's state, and a pruned list or a rebuilt hub loses nothing.
- **Events give the names.** Every version the hub confirms is stored with one `board-changed` for each phase its commit touched. What this computer only saved is `change-saved`, and no news. A change the session made alone is not told.
- **A stamp decides whether there is anything to compare:** the board's tip, the documents of main, who holds the phase. Most steps end there, after about 25 ms.
- **What a spec waits for** is one function, `graph/needed-work.ts`, for `crew wait` and for the news: the `needs` in its `CLAUDE.md` on main and the edges of its open phases.
- **A session with a phase** hears in detail about that phase, what it waits for, and a pause of the spec. Of other phases it hears which ones changed. Without a phase it hears everything about the spec.
- **It starts to listen before the plan is read** that it is shown (`context`, `claim take`, `session register`, `crew start --spec`). Listening again keeps what it heard. Taking a phase notes that it is its own, and the next hook compares everything. Giving it back ends its interest in who holds it.
- **After a rebuild nothing is told** until a command ran in the project, and the board, the claims and main's documents were read again. Each of these is empty for a moment, and a hook that saved then would tell something false or forget what a session needs.
- **One process per step.** `hooks/after-step.ts` runs the context budget and the news. `hooks/hub-news.ts` runs with each prompt and on reopening. Both do nothing inside a helper agent (`agent_id`) and make no hub. On Codex `hooks/codex.ts` does all of it, after every tool.
- **A look at the remote starts in the background** when the last one is over two minutes old or main's documents are behind (`sync/look-soon.ts`), because a session that only edits asks nobody. On reopening the hook waits up to 3 s for it.
- **Its own change that was not kept** is told by the hook, by `told_at`. A command shows it and marks it only for a session without a listener, because a helper can be the one that reads it.
- **Limits.** A reopened session hears at each prompt, and between steps again once `/spec` ran in it. A fork starts without a listener. A spec whose plan is in files hears only about what its `CLAUDE.md` needs. The overseer of the whole board hears through `crew wait`. Edited guidance in a phase file is not told. A change that is taken back before a hook saved it is not told as taken back, also when the session read it in a plan meanwhile. A change of its own that was not kept is forgotten when the session is silent for 14 days or the hub is rebuilt before it hears.

## 5. Handing over and saved edits

Decided in full on December 23 (`research/phase-10/2026-12-23-10.1-council-plan.md`).

- **One row per phase and folder** (`phase_folders`), written when the phase is taken: project, spec, phase, folder, session, when it was asked for and done, what was sent last, what was told, which copies were restored here. It is state, not a queue. Nothing of this goes into `unsent`: a row of a kind it doesn't know makes an older version hold all changes of that spec.
- **The hook only says that a turn ended here** and starts the sender when nobody sends. It sits before every early return of `hooks/unsaved-work.ts` and `hooks/codex.ts`, so neither `hooks.json` changes. `hooks/after-step.ts` says it too when the last time is over 5 minutes ago, because a turn can last hours.
- **The sender compares the folder with the remote** (`sync/send-work.ts`), after board changes and at its own pace of 10 s. An open claim attempt counts as a failed try as well, or it would never end while the remote is away. No answer from the remote counts for its pause and limit. A refusal settles the row until the next turn.
- **Commits** go to the branch by `publish/push-commit.ts` with its gate. `publish/branch-rules.ts` decides. They wait while the PR is ready for review or merged, a release holds the branch, the session lost its phase, both sides moved, or a commit holds a key. They are safe meanwhile, because the copy's parent is the folder's `HEAD`.
- **Saved edits** (`sync/saved-edits.ts`): a commit of the folder's state on `refs/spec-saved/<spec>/<phase>/<person, host and a digest with the folder>`.
  - **Each folder has its own ref,** and only the computer that wrote it replaces or deletes it. A folder made again at the same path is another one, told by inode and birth time of its `.git` entry (`workspaces/folder-id.ts`), so it never replaces the old copy.
  - **A copy goes only when each of its files is accounted for** (`sync/left-copies.ts`): `HEAD` has that very version, or a commit made in this folder since then changed the file, by the folder's reflog. A merge or a rebase is no proof. In a folder made again only the very version counts. While the folder goes on being edited, dropping some files is part of the work, and only losing all of them is not.
  - **Otherwise it is set aside** (`aside` in the row): it stays on origin, the next copy gets a ref of its own, the session is told once, and packs offer it. `edits discard` deletes it. Something else at the ref than was sent last is judged the same way before it is replaced.
  - For a phase that is done and that nobody holds, a copy goes once its session gave the phase back or was quiet for a day. Those set aside or without their folder go 30 days later. The remote is read first.
  - The folder's real index is copied to a private one, `git add -A` runs there, then `write-tree` and `commit-tree`. Branch, index and files stay untouched.
  - **What origin has is asked of origin alone** (`ON_ORIGIN`). Another remote can be a private one. Each commit that origin lacks is checked by itself, its message too (`sync/outgoing-commits.ts`). Every push of a branch asks this for the very commit that leaves (`PushGate` in `publish/push.ts`), `finish` and `merge-back` too. `close/points.ts` names a key before `finish` sends anything. `push --cleared <commit>` is the only way past it, on a person's word. When the check fails, the commit stays.
  - **A commit with a Git LFS file waits for a push that runs the project's hooks** (`runsHooks` in `sync/outgoing-commits.ts`), because the hooks send the file. Pushes that nobody asked for and `merge-back` skip hooks. `spec.ts push` runs them, and a lane may use it for this.
  - **Edits are compared with `HEAD` once its commits are clean,** else with the newest commit origin has. Left out and named: names and formats of keys (`sessions/secret-rules.ts`), also in the name of a file or folder, lines that set a password, token or secret without a known format (`sessions/set-passwords.ts`), dumps of a database, `wp-config.php`, the password of a `curl -u`, bearer tokens and Stripe test keys (`sessions/unsaved-secrets.ts`, never asked about commits), whatever isn't plain text (a NUL or no UTF-8), because nobody can find a key in it, files over 20 MB, ignored files that somebody staged, nested repositories, submodules, files of Git LFS, unreadable ones. When an outgoing commit holds a key or a Git LFS file, also one a later commit takes out, the copy starts from the newest commit the remote has. A commit with something unreadable is held like one with a key, except for pictures and fonts, told by their first bytes: somebody decided to commit them. The copy's message says "may hold a key" and never which kind, because everybody can read it. Journals are left out too. Only the session hears that, their names are not in the message.
  - In the middle of a merge or rebase the copy says so and keeps the other side as a second parent.
  - A copy that failed is an event for its session (`to_session`), told once.
  - This happens in every repository, public ones included (Anton, December 22). The secrets rule is the protection there, so it is tested with real key formats.
- **What can't be saved:** edits made after the last copy, when the lid closes in the middle of a turn. The pack says when the copy was made, never that everything is there.
- `sessions/saved-edits-rules.ts` decides what is sent and what is told, as plain functions.
- **Picking up:** `trees place` fetches the branch also for a folder that exists, and fast-forwards it when it is clean, behind, and no session, claim or crew worker needs it as it is (phase 2a). The pack shows the last person, time, tasks, note, questions and saved edits. It asks origin for the copies of the phases it shows, beside its other questions. Rounds don't read them.
- **Restoring** (`sync/restore-edits.ts`) moves the clean folder to the copy's parent, then puts its tree there uncommitted, merged when the folder has commits of its own. It uses a separate folder when that conflicts, when anything is in the way (ignored files too, Git overwrites them silently), or when the copy was made during a merge or rebase. It works on an index of its own, so a kill leaves no lock behind, and the next run goes on where files match the copy already. In a separate folder it does the same, and takes the next name when somebody worked there. The restored commit is noted in the folder's row, and packs here don't offer it again.
- **Continuing someone's phase takes their claim.** A person saying "continue the tags spec" is enough (Anton, December 22): `claim take --continue`. It asks first only when the other side showed life in the last hour: the newest of the claim, a commit, a tick, a note or the end of the turn a copy was made at. `--take-over` stays for a person who insists. The claim is swapped by its exact `remote_sha`, and the other person is told. A crew never does either.
- **A session that lost its phase** (`lostPhaseOf`) can't tick it or push from that folder, and a tick that still waits is handed back. Its own hub knows: the row is there, and the claim is somebody else's or gone. Releasing here removes the row. The new claim names only its last predecessor, so it proves nothing. The row also keeps every session that lost the phase in that folder (`lost`), because the next one there takes the row over. The question sits in `plan/push-gate.ts`, which every push asks: `push`, `merge-back --push`, `publish-docs`, `pr open`, `resolve-docs`. In the main folder documents still go.
- **"Take it over" on the same computer** moves the claim first and then both rows in one step (`enterInstead` in `crew/rules/entering.ts`), so an origin that refuses changes nothing, and a take that died half way is repaired by the next one. It asks for a closed release before it moves anything. The other session keeps running. A person's session is `released` and goes on with something else. A crew's worker is `ended` with `closing.takenOver`: its writes are refused, it keeps others out of its folder until it stops, and it never gets its place back by itself. One that is just starting, or that nobody can judge, is not taken over.

## 6. Closing

`spec.ts finish <spec>` replaces `session end`, claim release and prune as separate steps an agent has to remember. `close-check` stays as the reading half: the same checks and the same sentence, changing nothing. Prep, create, review, idea and a phase finished in the middle of a session need that, because the session goes on. The agent still writes the prose: note, lessons, documents. The command does and checks the rest, in this order:

1. The phase's tasks, status and spec status agree.
2. A hand-off note exists, or the phase is done with nothing open.
3. Spec documents are committed and on main, deleted ones too. Journals are not documents: nothing publishes one or asks for its commit. `finish` names what is new in them and closes all the same. One in a commit on a branch goes the way of that branch, because a commit is a decision.
4. Documents and board agree (the doctor has no errors).
5. Commits are on the remote, and nothing of this spec is unsent, except commits that wait for a release and are saved on their own ref (section 3).
6. It is noted that the claim goes back and the session ends, then finished folders and branches are removed. The sender does the first two, in this order and after everything from point 5 that leaves by itself.

The order and what each step needs is a plain function, `close/step-rules.ts`. `finish` keeps no progress of its own. Every step can run twice, so one that died is simply run again.

- **Closing waits for nobody** (Anton, December 24: "even if it was like 10 seconds, it would still be long"). `finish` judges by what the hub last saw of origin (`close/origin-seen.ts`) and asks origin only where nobody has looked yet. Unsent board changes and commits that the sender takes along don't block, and the sentence says "saved on this computer and being sent". Documents for main are still sent by `finish` itself, because a conflict there needs the agent. `close-check` begins with one look at origin, or none when the last one is fresh.
- **A tracking ref alone proves nothing.** It stays when its branch is deleted. So rounds note which branches are gone (`branches.gone`), and a ref counts only when it moved after the last look.
- **Noting that the claim goes back is the point of no return.** A run after it only ends the session and cleans up. It knows its phase from the hub's `claim-released` event. When another session is in the folder by then, nothing there is touched.
- **Each open point says two things:** whether it keeps the work here (`keepsWork`), and who settles it: `finish`, the agent, a person, or nobody now because the remote is away. A PR that isn't open is a person's decision and keeps nothing. Then the sentence says that the session can close, and names the PR beside it.
- **`finish` sends only when something isn't sent.** In a lane it runs only the push half of `merge-back`. When the shared branch moved, the point names `merge-back` and its gates.
- **`done` is set only when nothing finished waits for a PR,** because a crew drops a finished spec. In files the agent sets it.
- **A push that never arrived is sent again.** Origin's branch says whether it has the commit. Any session may go on with a save whose process is gone, also with another command. Only resolved documents wait half an hour for their own.
- **Whether a step worked is read, not asked.** The facts are read again after the send, and the claims after giving back (`ledger/decision-finish-judges-steps-by-looking-again.md`). `close/finish.ts` runs the steps through ports.
- **Whoever lost the phase** only ends the session and cleans up. Pushes ask by themselves in `plan/push-gate.ts`.
- **Folders:** prune alone decides (`ledger/decision-prune-alone-decides-which-folder-goes.md`). The session's own folder goes after it is gone, by the next sweep (`trees/sweep.ts`): a crew's tick or somebody opening a spec, at most once an hour. A folder is given away or removed, never both (`trees/folder-turn.ts`).
- **Nothing that is only there is removed.** `workspaces/why-folder-stays.ts` is asked by everybody who removes a folder, `resolve-docs` too. In this order: files Git was told to ignore changes of, commits that only the folder's log leads to (`left-commits.ts`: thrown away by a reset or left by a checkout, not rewritten by an amend or a rebase), what `git status --ignored=matching` lists, programs (`lsof`, `/proc` on Linux, paths in `ps`). An ignored file is excused by its name (`made-again-rules.ts`) or by the same bytes in the main folder or in a file that Git has. `dist` and the like need their tool's file beside them. They and `logs` are looked through for what people write, export or keep (`isSomebodys`). Builds copy such files too, and the same bytes in Git excuse those. In `node_modules` a repository counts, and a person's file directly in it. Log files never count. No answer keeps the folder, and only that one. What was found counts for a day. `kept_folders` in the hub remembers it and whether a person was told.

It prints every open point at once, or the one sentence. The points are found in `close/points.ts`, their table is `close/open-point.ts`, the facts `close/facts.ts`. `close-check` uses them already. The sentence states only what was checked. The session's own folder still exists at that moment, so the sentence says it will be removed, not that it is gone. A crew worker gets no sentence. Decided in full on December 23 (`research/phase-11/2026-12-23-11.1-council-plan.md`).

## 7. Rules, actions and the simulator

**Rules** are plain functions: state and a fact in, new state and actions out. No Git, files, processes, clock or random ids inside. They live with their domain: `crew/rules/` (`crews.ts` holds the rows, `slots.ts`, `slot-queue.ts`, `worker-life.ts`, `takeover.ts`, `entering.ts`, `held-by-questions.ts`, `worker-need.ts`), `claims/rules.ts`, `claims/release-rules.ts`, `sync/rules.ts`.

**A session enters its phase through one rule** (`crew/rules/entering.ts`). It finds the row of the crew that sent it, of the tab it was opened in, its own from before it stopped, somebody else's, or none. A tab gets its row before its terminal opens, and gives its slot back when no session takes the phase within 10 minutes. Any session of this computer may keep a tab's promise, in any free folder.

**A permission and a fact are saved differently.** Taking a slot, sending a start and waking a worker need the overseer of a running crew, checked in the same change that saves them. What was seen (it started, it never arrived, it ended) saves over an unchanged row, whoever brings it. Otherwise a takeover in the middle of a start would lose the worker's id.

**Pausing is `runs.state` alone, and no takeover writes it.** A pause counts whoever brings it, because it only stops new work. Handing off pauses and leaves the crew without an overseer.

**A choice can be out of date.** Between choosing a phase and taking its slot another worker can have finished it or asked something. So `admit` gets the worker that was on it last when it was chosen, and refuses when there is a newer one.

**A tick is one function** (`crew/actions/tick.ts`), and the simulator plays the same one: look after every worker, settle claims, take the rows as they are, read the board, choose, start. The rows come first, so somebody who finishes a phase in between counts as new on it and it isn't started again. It has no lock. Two ticks at once do no harm.

**Every tick looks after every worker of the computer,** also those of other crews and of people's own sessions. A crew without an overseer would keep its slots otherwise. One that can't be looked at stops none of the others.

**What a look at a host proves** is decided in `crew/worker-liveness.ts` and `livenessOf`. For two minutes after a message Claude's job file can be the one from before, so an end in it proves nothing. A worker is asked for in the Claude folder it was started from (`launch.home`). In another one everybody would look ended.

**A crew's worker that hands off keeps its row.** It releases its claim and still runs, and `close` ends it with what it made. Only a person's session gives its phase back at once.

**Actions** are carried out by one small runner, `core/run-action.ts`: save what is about to happen, do it, save the outcome. It works from any row it finds, so a process that died in the middle is continued by the next one. It gets its store passed in. What each action does stays with its domain: `crew/actions/launch.ts`, `message.ts`, `close.ts`, `claims/release.ts`. `crew/actions/look-after.ts` finds out what became of any worker and never sends work. A start whose process died before the send is withdrawn, not continued, because what the worker is told isn't stored. A start or message that was sent keeps its place for 2 minutes after the send, because a host may still act on it. After that `absent` counts.

`tests/simulator/` runs both with `fast-check` and a fake host and remote: random orders of launch, lost reply, crash, finish, message after the end, resume by hand, question, claim, takeover between apps, two clones, two machines, late sync, restart, and a rising `min_writer` while a wait runs. A crash or an expired lease can fall between any two of fetch, apply, push, answer and save. After every step it checks these. Phase 4 checks slots, targets, folders, questions, claims, releases and overseers. Phase 6 added the confirmed version and the lost lease. Phase 5 added the message to a running worker, the session that gave its phase back and what is found at an end. `min_writer` is covered by the hub's own tests. The others come with the phase that builds them: unsent changes and waiting commits in 8, news in 9.

- never two live workers on one target, in one folder or on one slot
- a worker that ended gives its slot back, and a start that was refused does too
- a question holds only its own phase and what needs it
- a phase never belongs to two people after both machines synced
- a release and a claim `mayStart` would refuse never both go on, in either order, also between the recorded merge and the next branch
- nothing but its sitter moves the branch a release has sealed
- a commit that waits for a release is on the remote before its session may close
- a confirmed version never goes backwards, and a holder that lost its lease changes nothing
- every unsent change lands once or is refused where its person sees it, and with the remote reachable it leaves without another command
- one crew never has two overseers that act
- every change is told to every session it concerns, at least once (from phase 9)

After a tick that nobody disturbed it checks that no crew with ready work and a free slot stays idle. Every run ends calm: everything answers, both crews tick, and then no start is open, no slot is held without a running worker, no claim is kept for no reason, a pause still holds, and every phase gets done.

The same steps also run against the real hub in a temporary file (`tests/simulator/crews-in-hub.ts`), fewer of them because every save waits for the disk, so rules and tables can't drift apart. Two people who share a board have a world of their own (`two-people.test.ts`): the real sender, claims and commands on two hubs, with pushes that get lost, come late or kill their process, and a release that holds a branch. It is told what each session heard, because a line that isn't so is a bug too. Sessions that listen have the third world (`news.test.ts`): two sessions and two people elsewhere, a hub of its own for each run, hooks that die before they print or save, a rebuild, old events that go. What they have to know is worked out from origin's documents (`what-concerns.ts`) and never from the news rules. `verify` always runs the simulator, whatever changed. Today `scripts/phase-tests.ts` runs only edited tests or direct importers, so it would skip it. Its limit is 3 s, because `verify` aims for ten. `verify` uses fixed seeds, so an unrelated change never fails by luck and a rerun can't hide a real bug. CI adds random ones through `SIM_SEED`. A failure prints its seed and shortest steps, and becomes a named case.

## 8. Moving to a new version

**One gate.** `min_writer` is checked inside every hub write and lease (section 1), and by every changing command that still writes files (`olderThanHub` in `hub/open.ts`, asked by `runtime/write-guard.ts` right before a command writes). It reads a hub that is there and never makes one. One that can't be read stops nobody. PR E raises it, and only its move does (`stopOlderPlugins`). `writer-floor.json` can't do that job twice: it stops versions from 2.74.0 up to PR C, and since phase 5 no code reads it. Versions before 2.74.0 don't know the floor. The raised record layout stops their board writes, and the `fifo-v1` marker and `crew-members.json.current` stay where they are so they can't start crews.

**Two moves:** `crew` in PR C, `claims-and-unsent` in PR E (`old-files/claims-and-changes.ts`). What is on disk says how far a clone is, so there is no stage to save: the floor file means older versions are stopped, a row in `moves` means its rows are in the hub (written in the same transaction), and missing old files mean they were put away. Each step can run again, and the next command goes on where one died. There is no going back.

**The crew's move, in this order.**

1. **No old version starts anything any more, on the whole computer.** Remember every clone of `crew-members.json` in `clones`, then move that file and `slot-queue.json` to `~/.spec-driven/moved-to-hub/`. It also names the Claude folder of all older workers, which goes into their rows. An old overseer or coordinator can't start or refill a crew without them, and its running workers can still tick, write their note and release their claim. So the wait in step 2 always ends.
2. **Each clone waits for its old workers.** Only one its host shows running counts, also an idle one that still has its claim. Every `crew` command there says `3 workers of the older version still run here: … New workers start when they are finished. Next: crew wait` and does nothing else, because the clone's rows are still missing. It names who stopped with its phase and what to do about it: answer it, or close it. `crew wait` ends when nobody runs any more, and when another one stops. Closing those sessions is enough.
3. **Fence:** under today's exclusive writer lock write `writer-floor.json`, with words for whoever opens it.
4. **Import** in one transaction, together with the row in `moves`, and only when that row is missing.
5. **Put away:** the old files go to `spec-board/moved-to-hub/`, `crew-machine.json` last. `crew-rows-*` are deleted. While one of them is there, the next command that changes something finishes this. A file that was kept is never replaced.

**Which clones.** Every command looks at its own clone. The first start of a worker also moves the others in `clones`, because the six slots are shared. Another one whose workers still run holds up only new workers. One that can't be moved is named and holds up nothing, or a broken clone nobody uses would stop every start. One whose folder is gone holds up nothing either: nobody can work there.

**The second move, `claims-and-unsent`,** runs right after the first one, in the first command that changes something in a clone, and for that clone only. Another one keeps its files until somebody works there, as its queue always waited for that, so a remote that is gone slows nobody else. A clone whose crews still wait for older workers waits with them, because those workers can't read `min_writer`. The order matters:

1. Raise `min_writer`, which stops 2.100 and 2.101 on the whole computer, and keep when (`min_writer_since`).
2. Take the lock file older versions stop at (`old-files/older-writers.ts`). It waits 1.5 s for an older writer. Commands of this version that start together wait up to 45 s for each other there.
3. Ask the remote (`ask-remote.ts`), when there are changes or claims to compare. Only now nothing of an older version can still arrive. Without an answer everything stays in files, the command says so and goes on, and the next one asks again.
4. Save everything together with its row in `moves`, put the files away, start a sender.

- **Unsent changes** keep their order, their author and their clone, and go before whatever waits already. One that was refused for good or can't be read is named and stays in `moved-to-hub/outbox/`. One that waited for a release, or that an older version couldn't judge, comes in.
- **A change that landed while its answer got lost** is not made again. The board's documents can't show that for most commands, its commits do: planned on the board before a commit from that second or later, the change gives exactly the documents of that commit (`landed.ts`). One commit proves one change.
- **Claims:** the remote decides. A file without a claim there is named and never pushed. Without an origin the file becomes the row.
- **Publishing files** are only put away. An unfinished one is named by its commit, and publishing again compares with main first.
- **Workers of the older version** (from before `min_writer_since`) are named once, not waited for. They can't tick any more and would keep a slot unseen.
- **A lock nobody can account for** holds the move for an hour at most.

**A saved change that is not kept** says what it was (`record/change-words.ts`). Its session hears it. When that session is closed, whoever loads a spec or changes a plan in the project next hears it instead (`sessions/dropped-changes.ts`). A Codex session can't be judged there and has a day.

**The board's layout** is a number of its own now (`BOARD_LAYOUT` 7 in `meta.json`), above every spec's. The first write of this version raises it. From then on older versions neither read nor write that board, on any computer. That is intended: everybody restarts after updating.

**Looking moves nothing.** `reachOf` says what is moved before a command, for both hosts. Commands on the `onlyLooks` list, `context` and `lessons` leave the old files as they are, because people and agents try new code in real projects. They say that a clone was not moved yet and which command moves it, never that it has no workers. `--help` and unknown commands open nothing.

**Which crews go on by themselves.** In the old files `state: running` only meant that nobody had paused the crew. It started work in the background only with the section `## Delegated successor`, which its overseer's own tick wrote. A crew comes in running when it has that section and the session of its overseer is open. Every other open one comes in paused, and its overseer or whoever takes it over resumes it. The move names the crews that worked before and don't now. An old grant after a takeover counts too, because the overseer has to be there either way.

**What the import does with a row.**

- It has its own lenient reader. A row that can't be read is named and left out. A row that can be read is never dropped. A row the hub refuses all the same is named and left out, so no row can make the import fail. Lines under `Questions` that nobody can read are counted. The event of the move names all of these too.
- An old run beside an open one for the same spec comes in finished. What the hub has already, under the same id, stays.
- Workers that were closed before count as told. An end that the move finds is told by the next tick.
- `launch-released-*` come in as ended workers with their closing facts, or retry limits start from zero. Two rows with one launch key are one worker, and the closed one counts.
- A reservation takes a place unless its host shows that it ended. A row that stands only in a run file takes one only when its host shows it running. Otherwise it comes in as ended a moment ago, so it is looked at for one more hour.
- **A Codex worker nobody can read** counts as not running, or the wait might never end. It keeps its place all the same, because it may still work. The move names it and its session, and so does every tick of its crew. If it does run, its next write is refused by the floor. It gives its place back once Codex says that it ended, or when the user says that it is over (`crew give-up`). Nothing does that by itself.
- Every row is checked with `clashWith` first. One that clashes comes in as ended, and as `astray` when it has a session. Slots get new numbers, babysitters none, and workers beyond six have none.
- Every start gets a time it was sent. A Codex start without a thread was never sent.
- The launch key stays the worker's id, because a Codex worker's saved shutdown contains it. An owned Codex row has lost the digest of its first message, so it comes in without one.
- *Continue phase* and the markers of a review come along. A phase that was stood down is offered again like *Continue phase*, because overseers started those by hand and nobody would remember them. The queue doesn't come along: crews ask again.

**What a move has to say** is saved with its row in `moves` and told once, by the next command there that somebody reads. A background tick that moves another clone tells nobody. The first line is `Moved to the hub. Restart the other open sessions.` A session from before PR C shows its own words, `repository requires a verified managed writer`. The release note explains that this means "restart".

The release note says the same. Taras restarts his sessions after updating.

## 9. What goes away

| Phase | Deleted |
|---|---|
| 1 | Unused production files, their tests, helpers and docs |
| 2 | `CrewHost`, `CrewRuntime`, `WorkerReaders`, `jobInventory`, `endedJob`, `sessionPresence`, `observeWorker`, `job-signals.ts`, `wait-signals.ts` |
| 5 | `reservations.json`, `crew-rows-*`, `slot-queue.json`, capacity locks, `crew-members.json`, `crew-machine.json`, launch and pickup receipts, `launch-released`, run witnesses, every reader of `writer-floor.json`, the tables inside run files, and the recovery code for each |
| 7 | The code for `spec-board/base` and `record` (the overlay stays as `visibleDocuments`), `crew-wait`'s own remote reads, the board page's own sync. The folders themselves stay for sessions of older versions. The release that deletes `crew/move/` removes them |
| 8 | `claims/*.json` with their takeover and release receipts, `outbox/`, `flush.lock`, `handoff-intents/`, the writer lease with its board-edit scopes, `publication-*.json`, offline claims, the commands `record sync` and `sync-main` (the function stays, the sync calls it) |
| 9 | `plan-changed.ts`, `plan-version.ts` with its memory, `overseer-notice.ts`, `hub/wait.ts` |
| 11 | `session end`, claim release and the prune call as separate steps |
| 12 | The second dispatcher of Codex with its permission lists, `CallerContext`, `--observe`, `page summary`, the proof of the calling app server, `managedReaders` |

## 10. Between the releases

- **The startup check.** `runtime/package/candidate.ts` refuses to start Codex commands and automatic crew starts when a packaged file is missing. Modules are found from their importers. Only entries, hooks, instructions and manifests are listed by name.

## 11. Known limits

- **PR sitters have no copies.** Their claims name a PR, and they push on purpose.
- **A tick pushes its commit also to a branch in review.** It is one push per task, asked for by name.
- **Where GitHub never answered,** or the remote is none of GitHub's, nobody can tell a PR in review, so commits go to their branch.
- **A turn that somebody interrupts** has no end for a hook. Its edits leave with the next one, or after 5 minutes of steps.
- **A session that lost its phase can still write its note** (`phase note`, `phase park`). It pushes nothing.
- **A take-over on another computer** is known here after the next look at the remote, up to 15 s later.
- **Codex sandbox:** a default sandbox can't write `~/.spec-driven`, `.git` or reach the network. The hub refuses with the text in `design.md`. Never widen permissions ourselves.
- **Linux:** Taras works there. SQLite is Bun's own copy. Locks, the process table and file rights are checked by the hub's tests in CI, which runs on Linux.
- **Clocks differ between machines.** Order across machines comes from the remote's history, never from times.
- **Synced and network folders** are not supported for the hub.
