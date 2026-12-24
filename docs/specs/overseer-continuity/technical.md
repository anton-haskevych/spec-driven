# Technical — instructions that last, and one command that rotates the overseer

Paths start at `skills/spec/tools/`.

## 1. What this builds on

This starts after [fast-spec-operations](../fast-spec-operations/technical.md) is finished. The table was checked against its code on December 24, before phase 1.

| We use | It gives us | Where |
| --- | --- | --- |
| `runs` in the hub, `change` in `hub/change.ts` | One transaction for a state, its event and its check. `runs.id` is new for every start, `finished_at` says when it ended | `hub/schema.ts`, `crew/crew-store.ts` |
| Takeover as one change to `runs.overseer` | The old overseer's next write fails. Workers and a pause stay. Every change of a run is saved by `saveCrews` | `crew/rules/takeover.ts`, `commands/crew/start-crew.ts` |
| `WorkerHost.start` with its gate, `find`, `stop` | Starting a session on either app, saved before anything is sent, and looked up when the answer was lost. `find` says unknown while the process that launches may still run | `runtime/worker-host.ts` |
| `StartRequest` | Title, prompt, folder, permissions and an optional brief as plain values | the same file |
| `core/run-action.ts` | An action that continues from any row a crash left | |
| `livenessOf` | The only proof that a session ended | `runtime/liveness.ts` |
| `tell` and `workers.message` | Telling a worker once, working or idle. **One message per worker can be on its way.** There is no `messages` table and no `crew/tell-worker.ts` | `crew/actions/message.ts` |
| `hooks/after-step.ts`, the prompt hook | Reaching a working or returning session on both apps | `hooks/hub-news.ts` |
| `crew/rules/`, `tests/simulator/` | Plain rules, tried in random orders with crashes | |

**What it left to us:** a chat's history was read through `WorkerHost.conversation`, by the takeover text alone. Phase 1 replaces that with `OverseerChat` (§7).

**Files with another name than the phases say:** `commands/crew/overseer.ts` is `show-crew.ts`, `commands/crew/tick.ts` is `tick-crew.ts`, `commands/crew.ts` hands every command but `crew board` to `commands/crew/crew-commands.ts`. `commands/crew/tick-refill.ts` is gone: chosen launches and refills both go through `crew/actions/launch.ts`.

The research in this folder describes 2.97.23. Its failure cases still hold. Its file map does not.

## 2. Words

| Word | Meaning | Not |
| --- | --- | --- |
| **rotate** | A fresh chat becomes the overseer, by `crew rotate`. The crew docs use this word already. People read "moved to a new chat" | move (`phase move`, the hub's `moves`), switch, transition |
| **take over** | A session becomes the overseer, by `crew start` | transfer, pickup |
| **hand off** | Stand down for later, as today | |
| **instruction** | Something Anton wants or decided that lasts longer than this turn | guidance, steering, correction |
| **promise** | Something the overseer told Anton it will do. Workers never read it | |
| **briefing** | What `crew overseer` prints for whoever runs the crew next | |

## 3. Instructions

```sql
run_overseers    (run TEXT, n INTEGER, session TEXT, home TEXT, from_at INTEGER, until_at INTEGER,
                  noted_through TEXT, PRIMARY KEY (run, n))          -- the last message in that chat that was dealt with
run_instructions (id TEXT PRIMARY KEY, run TEXT, kind TEXT CHECK (kind IN ('instruction','promise')),
                  spec TEXT, phase TEXT, for_workers INTEGER, words TEXT, meaning TEXT, why TEXT,
                  replaces TEXT, said_in TEXT, ended_at INTEGER, by_session TEXT, made_at INTEGER)
```

- **`run_overseers`** gets its row in the same change as every takeover, the first start included. It says which chats still hold messages nobody noted, which session used to run a crew, and which number the next title gets. Triggers on `runs` write it, so a takeover by an older version is there too and no look has to repair anything. A crew that ran before the table gets its row when the hub is brought up to date. `home` is the Claude folder of that chat. The app is in the session id.
- **A chat has one mark.** A session that takes the crew back, or starts the next one, goes on from it. In a crew that starts again under the same name, what was said in that chat before the earlier crew finished doesn't count.
- `words` is what Anton said, copied and never edited. `meaning` is the overseer's one-line reading of it. `said_in` names the messages. An answer to a board question stays on the board and is not copied.
- `spec` and `phase` say what it is about. Both empty means the whole crew. `for_workers` says whether workers read it too.
- `replaces` is a JSON list of ids.
- Rows leave 14 days after the crew finished, by a named `bookkeeping` operation. Both tables come back from the damaged hub. Anton's words are never put into `unsent`, an event, a log or a command line.

**What applies to whom** is decided in `crew/rules/instructions.ts` only.

- A reader is a spec with a set of phases. A worker has one phase, a babysitter all phases of its PR group, the overseer everything. An instruction about phase 3 also counts for 3a.
- `currentInstructions(rows, reader)`: the rows about this reader, without the ended ones and without those that were replaced for this reader. So "for the weekly report only" replaces the format there and nowhere else. The overseer and a babysitter with more phases keep the wide row, and get the narrower ones that count instead of it (`except`).
- A replacement at least as wide as the old row replaces it for good. A narrower one is an exception: when it ends, the wide row counts there again.
- `instructionChanges(rows, reader, known)`: what is new to one worker and what no longer counts for it. It compares the answer of the function above with the ids that worker knows.

**Commands.** Agents run them.

| Command | Does | Writes |
| --- | --- | --- |
| `crew note --file <note.json>` | Saves instructions and promises, ends earlier ones, marks messages as dealt with | Hub, current overseer only |
| `crew overseer [--spec <spec>]` | Prints the briefing, for the current overseer too | Nothing, as today |
| `crew instructions [<spec> [<phase or group>]]` | Prints what applies there now. For workers, and for "what are you holding me to?" | Only that a worker which asks about its own work has heard it |
| `crew rotate [--spec <spec>]` | Starts the next overseer, or finishes or cancels a rotation that was interrupted | Hub, current overseer only |

Which commands change something, may start somebody, work before the move out of old files or need no board is one data-only table, `crew/crew-actions.ts`. `runtime/write-guard.ts`, `commands/crew/arriving-worker.ts` and `dispatch.ts` read it. `commands/crew/crew-commands.ts` maps the names to functions, and the compiler refuses a missing one.

**Messages nobody noted.** A chat's history is on disk and survives a crash, so messages are not copied. `messages(session)` returns what a person typed in one chat, with ids, and `crew/rules/noting.ts` says what comes after the mark. Each message carries the end of the answer before it, because "yes, 2" means nothing alone.

- **Claude, checked on 2.1.357.** A person's message has `origin.kind` `human` and a `promptSource` (`typed`, `queued`, `suggestion_accepted`). Typed while the overseer works, it is an `attachment` row of type `queued_command` with origin `human`. Our own `claude --bg` prompt is `human` too. A slash command has no `promptSource`, a plain text has `typed` (2.1.358), so our tools start chats with a command and nothing in front of it. In a chat whose rows have `sessionKind` `bg` the first message is unclear in any case. Other agents are `peer`, notifications `task-notification`. Rows count wherever the session's folder was at that moment. A `human` row with another source is unclear (2.1.358 writes `sdk` in a cloud session). One without a source is left out only as the first of its chat, where our launch prompt stands. A message that still waited in the queue when the session ended is a `queue-operation` row without a sender, so it is unclear too.
- **Codex.** `desktopDelivery` (`runtime/codex/worker-observe.ts:55`) already recognises a message another thread sent. A thread's first message may be our own launch, so it is unclear. Its chats are read with `thread/items/list` in small pages, because one answer may hold 2 MB and an overseer's chat has far more. The message of a running turn is in there, also from another server. A message whose sender is unclear is shown as such and approves nothing.
- **A note names every message it deals with,** as the source of an instruction or as nothing to keep. If it skips one that came before, or a new one arrived meanwhile, it is refused and prints that message. Running the same note twice changes nothing. The words are checked against the message, so nobody writes them from memory.
- **Long chats.** The apps cut long output, so messages are shown in parts of 16,000 characters, each message whole. A note has to name the part it was shown.
- `crew tick` says how many there are. A background tick doesn't ask.
- The briefing and `crew tick` look at every chat of the run after its own mark. So a message typed during a rotation, or later in an old chat, is found by whoever runs the crew.
- An unreadable history is named with the last message that was noted.

**The briefing,** in this order: paused or running, current instructions and promises, messages nobody noted in full, open questions and holds, then the live facts it prints today. It replaces the last 30 excerpts. Instructions are never cut. Whoever may take the crew over also reads the old overseer's last words, where `Overseer rotated:` stands.

## 4. Workers

- `crew/actions/launch.ts` adds the current instructions to every brief: chosen launch, refill, babysitter, merge-back only. A babysitter whose group can't be read isn't started while the crew has instructions for workers.
- **A worker's row says which instructions it knows** (`workers.known_instructions`, ids). They are saved with its start, and with a message once that arrived. Who still has to be told what is worked out from that, so nothing else is stored. `crew note` tells them after it saved, and every tick tells who is left. The instructions are among the facts a wait compares, so a note that died wakes the next tick.
- Codex and cloud workers are told by `tell` in `crew/actions/message.ts`, through `crew/actions/tell-instructions.ts`. One message is on its way at a time. An answer that a cloud worker never confirmed goes first.
- **A Claude worker here** is reached by the overseer's SendMessage only, and nothing proves that it was sent. The worker counts as told once it ran `crew instructions` for its own work. From five minutes after the change on, ticks name the ones that didn't.
- What a worker here gets: ``Anton changed what counts for phase 4 of reports (i12 is new, i4 no longer counts). Run `crew instructions reports 4` …``. The name is the git name of whoever runs the crew.
- **A cloud worker** gets the words themselves, in its first message and with every change, because it has neither the plugin nor the hub. `claude --cloud` takes them on a command line, the one exception to §3. A worker that an older version started gets the words too.
- `crew note` prints who was told, who the overseer has to message itself, who reads it at the start, and who still follows an older one and why.
- Whether the work follows an instruction is the overseer's check before it accepts the work. `oversee-crew.md` says so. Anything Anton said goes through `crew note`. `--note` on a launch is for facts about that one launch.

## 5. The rotation

```sql
rotations (id TEXT PRIMARY KEY, run TEXT, n INTEGER, by_overseer TEXT, title TEXT,
           stage TEXT CHECK (stage IN ('starting','started','cancelled','done')),
           sender TEXT, start TEXT, session TEXT, why TEXT, made_at INTEGER)
CREATE UNIQUE INDEX one_open_rotation ON rotations (run) WHERE stage IN ('starting','started');
```

`sender` is the process that starts it, `start` the identity the adapter's gate saved, `why` the reason of a cancelled one. The rule is `crew/rules/rotation.ts`: row, crew and what was seen in, next row out. The effects are `crew/actions/rotate.ts`. Starting a session and settling a lost answer is `crew/actions/start-session.ts`, which a worker's launch uses too. It answers with a plain fate, and each caller makes its own row of it. The table comes back from the damaged hub. The rows are part of `Crews`, so a takeover and the end of its rotation are one change.

**A row counts only while `runs.overseer` is still its `by_overseer`.** So any takeover ends it, also one by an older version that doesn't know the table. A takeover by this version also closes the open row, so it can't count again when the first overseer comes back. A `done` row makes nobody special: that chat is an ordinary one.

| Stage | What happens | Next |
| --- | --- | --- |
| none | `crew rotate` by the current overseer, crew not finished or handed off | `starting`, saved before anything is sent |
| `starting` | Started | `started` with the session |
| `starting` | Not started | `cancelled`, the reason is printed |
| `starting` | No answer, or the process died | unchanged. The next `crew rotate` or `crew start` asks `find` |
| `starting`, `started` | `crew rotate` again within 10 minutes | unchanged, it joins the wait |
| `starting`, `started` | 10 minutes are over, or the started session is proven ended | `cancelled`, then the session is stopped if there is one. One that stopped at a question before its first step stays open for the answer |
| `started` | That session runs `crew start` | `done`, and it is the overseer, in one change |
| `starting`, `started` | Someone else takes over, or the crew finishes | no longer counts |
| `cancelled`, or no longer counts | That session runs `crew start` or `crew overseer`, or its start answers late | refused, also with `--replace` and when the crew is finished. It says so and stops. Any other chat can take over |
| any | Pause or resume | unchanged |

- **One path changes the overseer.** The takeover rule, `crew/rules/takeover.ts`, gets one more reason to allow it: the caller is the session of a row that counts. Only session ids are compared. A row without one is settled through `find` first, when the caller has its title, and unknown means "try again in a minute". No token travels in the prompt.
- **Cancelling comes before stopping.** From then on that chat is refused, so a new start is safe even when the stop can't be confirmed. If its id never came back, `find` recognises it by title, folder and time. `n` never repeats on a spec in one clone.
- **The prompt** is the ordinary `/spec oversee-crew [<spec>]`. The title follows the house format, `reports oversee-crew 3`, or `oversee-crew 3` for the whole board. Its number counts chats. `launch/title.ts` once read it as a phase. `launch oversee-crew` stays refused: only `crew rotate` starts an overseer. Nothing stands in front of the command, or Claude keeps the prompt as typed by a person.
- **It uses no worker slot** and has no `workers` row, because every reader of workers would have to skip it.
- **Until the takeover the old overseer works on.** `crew rotate` runs in the background like `crew wait` and ends with where the crew is, or that the old chat is still in charge.
- **Pausing is `runs.state`.** No takeover writes that column. "Finish this and pause" is `crew pause` at once, because running workers finish during a pause. "Explain first" is a pause and a takeover.
- **A launch the old overseer was in the middle of** has its own row and is settled from it by whoever looks next.
- **The first thing a new overseer does:** `crew tick --no-launch`, then a normal tick if the crew is running.

## 6. When

`rotationDue({ tokens, window })` in `crew/rules/rotation-due.ts` is true from `min(650_000, window - 32_000)`. An unknown window counts as large. Unknown tokens are never due.

| Tokens | Window | Due |
| --- | --- | --- |
| 649,999 / 650,000 | 828,400 | no / yes |
| 167,999 / 168,000 | 200,000 | no / yes |
| 650,000 | unknown | yes |
| unknown | any | no |

- **Who is asked:** `crewsOfChat` (`crew/overseer/crews-of-chat.ts`) is one look in the hub. A session `directs` crews that aren't finished or handed off, paused ones included, and it `left` those that somebody else directs now. One that holds a phase meanwhile is about that phase and left none.
- **After a step** (`hooks/after-step.ts`) an overseer gets its own line instead of the 500K and 700K ones, at the first step and every 8th. For an hour after it began a move it gets none, so nobody is told again while the move is under way or right after it failed. A chat that left its crew gets no line at all: it has nothing to hand off.
- **With a prompt** (`hooks/hub-news.ts`) it gets the same line. Claude drops the hooks of a skill when it reopens a chat (tried on 2.1.358), and the prompt hook belongs to the plugin. It also comes when a `crew wait` ends. Both share one counter.
- **Tokens:** the growing tail reader in `sessions/usage.ts` takes the row parser as an argument. Codex writes `token_count` with `last_token_usage.input_tokens` and `model_context_window` in its thread log. Cached tokens are already in that number.
- **Claude reports its window** in the payload of `PostToolBatch` (`context_window.context_window_size`, 2.1.358), but not with a prompt, where it counts as unknown.
- **The app may summarize first,** and then the count is low again. `SessionStart` with source `compact` tells an overseer to read `crew overseer` and run `crew rotate`. That it was summarized is kept with the counter, so it is reminded until the crew has moved. Codex has no such hook in our manifest. There a count of 0 says it, which stands in the log only right after a summary.

## 7. The two apps

What differs is one small interface, `runtime/overseer-chat.ts`, with one implementation per app. `commands/` and `hooks/` pass it in, chosen by the app of the chat in question, not of the caller. It is not part of `WorkerHost`, because a chat with a person is not a worker.

```ts
export interface OverseerChat {
  messages(session: string): Promise<Result<PersonMessage[]>>;                   // each with id, text and sender: person or unclear
  permissions(session: string): Promise<Result<string>>;                         // in the app's own words, for StartRequest.permissions
  show(session: string): Promise<{ command: string } | { link: string }>;         // how the person opens it. A command gets a tab
  next?(session: string): Pick<WorkerHost, "start" | "find">;                     // starts the chat after this one, where a worker's start would leave it out of reach
}
```

| | Claude | Codex |
| --- | --- | --- |
| Start | `claude --bg` in the main checkout | A thread in the main checkout, where the old chat lives: in Desktop, or on the shared server for a terminal |
| Permissions, as the old chat had them | `permissionMode` on its latest message | Full access with `never` or `on-request` and its reviewer, from the latest `turn_context` or `thread_settings_applied` in its log. Any sandbox is refused |
| Show it | A tab with `claude attach <id>`, without taking the focus, once the new chat has the crew. The line to type is always printed too, and it is all there is in Orca, which only starts new chats | A link to the thread. On the shared server `codex resume --remote unix:// <id>` |
| Must be tried for real | Tried, see below. Only a whole rotation with the released command is left for phase 5a | Tried, see [the trial](research/phase-4/2026-12-24-trial.md) |

**Tried on a Mac on December 24 with Claude Code 2.1.358.**

- **A background overseer runs a crew.** It takes over, directs real workers and waits in the background. A person can attach and type into it. On 2.106.0 a fresh one took a crew over by itself.
- **Idle for an hour.** Claude ended a background chat 60 minutes after its last turn, and it left `claude agents --json`. One whose background command still ran was `busy`. So an overseer with a `crew wait` is not idle, also while its crew is paused, and `oversee-crew.md` keeps one running then.
- **What brings an ended one back:** `claude attach <id>` and typing. It goes on in the same conversation with the same session id. One that was idle for 18 hours did. SendMessage doesn't: `No agent named … is reachable` (tried on a chat ended with `claude stop`).
- **A new chat can stop before its first step.** With `--permission-mode` `default` and `auto` it halted at `New MCP server found in this project`, before it read its prompt. Its row is then `blocked`, without pid, status or `waitingFor`. Such a chat is not taken for ended (`asksBeforeItsFirstStep` in `crew/worker-liveness.ts`). When its ten minutes are over it is cancelled like any other, but not stopped, and the old chat names the `claude attach` line, so that the person can answer. Without that question both modes ran `crew overseer` without asking. With `bypassPermissions` no chat asked.
- **Not tried:** the whole `crew rotate`, because it isn't released.

**Codex, tried on December 24.** Only the server that has a thread loaded may write to it, and Desktop has a server of its own. So a next chat on the shared server could be read in Desktop and not answered, for as long as its `crew wait` runs. `runtime/codex/next-chat.ts` starts it for Desktop in four steps: a short-lived server of our own makes the thread, names it and stores the rights; `thread/queue/add` leaves the first message there; `open codex://threads/<id>` lets Desktop load it, and Desktop starts the message by itself; the focus goes back to whoever had it. When Desktop doesn't open it within 20 seconds, the message is taken out of the queue again, and only then the chat counts as not started. After a crash `find` does the same. Neither Desktop nor the shared server found: refused, never a fallback to the other place.

Permissions that can't be passed on cancel the rotation with the reason. That counts as a try, so the line to move comes back an hour later at the earliest. There is no `size` in this interface: the hook that needs it has the transcript's path and the window in its payload.

**The tab.** `openTab` in `launch/open-terminal.ts` opens one, for launches too. Only the process that started the new chat does it, so a second `crew rotate` opens no second one. A background chat has no `TERM_PROGRAM`, only `ITERM_PROFILE` (2.1.358), so that counts as iTerm when nothing else is known. The script stops when iTerm doesn't run.

**The old chat.** `run_overseers` tells the prompt hook that this session used to run a crew. The message stays where it is, in that chat's history, and the current overseer finds it there. The hook keeps one line with the crew that says so and never what was written (`crew/overseer/wrote-elsewhere.ts`, in `run_notes.unsaid`). It belongs to the crew and not to a session, so it outlasts another move. The overseer's `crew wait` ends for it, its tick prints it, and only a tick or a `crew note` takes it away. The old chat gets its text word for word:

| Current overseer | What wakes it | The old chat says |
| --- | --- | --- |
| Its session is there and its `crew wait` runs | That wait ends for the line | I passed your message on |
| Its session is there, working or idle | The old chat sends it the line with SendMessage first, in Codex with `send_message_to_thread` | I passed your message on, once that was sent |
| Can't be reached, or sending failed | Nothing | It reads your message when you open it, and how |

The pid of a wait alone proves nothing, because it can outlive its session. An event with `to_session` was the first idea: it is lost when the crew moves on, and whoever prints it uses it up.

What Anton types in an old chat counts as if he had typed it in the current one, approvals too, because the history proves that a person typed it. **The prompt hook also fires for notifications and for other agents' messages** (tried on 2.1.358). Its payload doesn't name the sender, and the transcript has the message only later, so the wrapper in the text decides (`runtime/claude/prompt-sender.ts`). A wrong guess costs one look for nothing. A slash command is for the chat it was typed in.

## 8. Tests

The simulator gets four steps (note, rotate, take over, a person types in any chat of the run) and checks after every step:

- a pause that was confirmed is still in force
- never two overseers that act, and never two chats that may take over
- every message from a person is noted or in the next briefing, also when an overseer dies before noting it
- a crew whose rotation failed still has its old overseer and can rotate again within 10 minutes

That after a note every affected worker was told, or is listed as not told, is held by `tests/crew-note.test.ts`.

| Behaviour | Where |
| --- | --- |
| What applies to whom: narrower, wider, ended, overseer only, PR group, split phase | `tests/crew-instructions.test.ts`, table |
| Who has to be told what | the same file, table |
| Who was told, a note that died, a lost message, a Claude worker that didn't read it | `tests/crew-note.test.ts`, for the cloud `tests/cloud-commands.test.ts` |
| A note that skips a message, a message that arrives meanwhile, the same note twice | `tests/crew-note.test.ts` |
| Every row of the table in section 5 and every reason to allow or refuse a takeover. Refusals change nothing | `tests/crew-rotation.test.ts`, table, and `tests/start-crew.test.ts` |
| The command and the new chat, which does what it is told: lost answer, late chat, a process that died | `tests/crew-rotate.test.ts` |
| Crews that move in random orders, the lost pause | `tests/simulator/moving-crews.test.ts` |
| The table in section 6, and the hooks for an overseer, a paused one, one that left, a worker, a reopened chat and a summary | `tests/crew-rotation-due.test.ts` |
| Typed, queued mid-turn, accepted suggestion, our own launch prompt, other agent, notification, after a `cd`, unreadable | `tests/overseer-chat.test.ts`, fixtures per app |
| Rows of every start and takeover, one mark per chat, two weeks, damage | `tests/instruction-store.test.ts` |
| Permissions carry over, unreadable ones refuse | `tests/overseer-chat.test.ts`, `tests/crew-rotate.test.ts` |
| A refill, a chosen launch, a merge-back and a babysitter carry the instructions | `tests/crew-note.test.ts` |
| A message in an old chat: waiting, working, idle, gone, a dead wait, a late row, another move, a notification | `tests/old-chat.test.ts` |
| One tab, and only the line where none can open | `tests/crew-rotate.test.ts` |
| Two moves in a row with a window of 200K | `tests/two-rotations.test.ts` |
| Codex: where the next chat starts, rights that don't hold, a message taken back, a lost answer, a process that died | `tests/codex-next-chat.test.ts`, the focus in `tests/codex-desktop.test.ts` |
| Codex: size, summary, rights and a running turn in a log | `tests/codex-chat-log.test.ts` |
