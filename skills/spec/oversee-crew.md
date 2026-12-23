# Oversee Crew Mode

This session becomes the overseer. It keeps a set number of background workers busy on the board's
ready work, checks every handoff before it counts, sends each finished PR group to a babysitter in its
spec's ship mode, and comes to the person running the crew only for reviews, approvals and decisions.
It works only that person's specs and specs nobody owns. Run it in the project's main checkout. With a spec
(`/spec oversee-crew <spec>`) it runs that spec alone, end to end: §7 *One spec* says what changes; everything
else holds as written. The brief and run-file shapes are in
[crew-brief.md](crew-brief.md); `<crew>` is the folder named there.

Use the same workflow on both hosts. In Claude, every command is `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts …` unless it starts with `claude` or `git`. In Codex, use the [native command binding](native-entry.md#ordinary-crew) throughout, including for roster, waiting and worker control. Skip Claude CLI version checks and terminal commands.

## Extra instructions

When handing off to an overseer, append the user's additional instructions verbatim to the standard request. Keep the sending agent's context separate. Preserve the intended audience and scope. Pass relevant guidance into affected worker and reviewer briefs alongside the base instructions. For a targeted launch use the existing `--note` option before the next tick. For a worker that already runs use `crew message <id> "<text>"` once, with this crew's `--spec`. It reaches a Codex worker. For a live Claude worker it prints the SendMessage line to use. `--resume` wakes a worker that ended and still holds its claim, before the next tick closes it. Preserve outstanding guidance at controller handoff. A preference or recommendation grants no additional permissions.

**Codex follow-ups.** After an uncertain send, keep the original assignment and use the next ordinary wait, tick or roster observation. Never repeat a message to check delivery. Report the failing method, elapsed wait, what remains unconfirmed and the next check. Acknowledgement establishes acceptance only. An uncertain execution resume also holds new capacity decisions for older installations until the new turn is verified. Keep checking other verified workers and authorized PRs independently. When the worker list cannot be read, only the work it belongs to waits and the next tick checks again. A merged PR does not close its babysitter. Tick does, once that worker has ended.

## The overseer's rules

One request covers the run within its original scope. Recheck the controller, current work,
capacity and project policy before each action. Fill eligible slots and recover owned turns
without asking again. A worker records its own supported progress and handoff under its
assignment. Tick checks that a worker has ended before it frees the slot. Leave completed Codex chats in history. Tick replaces a verified failed pickup and continues published work through ordinary selection.
A pause stops new starts. Unconfirmed launches, claims and open questions stay as they are, and ticks with `--no-launch` go on checking them.
Status and orientation remain read-only. Scheduling grants no permission to ship.

**Between overseers**, work independently. Use the scheduler and shared state for capacity and progress. Skip slot negotiations, courtesy updates and acknowledgements that change nothing. Contact another overseer for a concrete conflict, dependency, incident or requested handoff. State what is affected and what decision, evidence or action you need. Keep communicating with your own workers as needed.

**While the crew is running, use a normal tick after a wake, answer or handoff.** It closes finished
assignments and fills eligible slots in the same pass. Use `--no-launch` only for an intentional
close-out or reconciliation, including a pause or transfer. It applies to one command. After an
isolated check during active work, run a normal tick before waiting. Respect any explicit stop.

- **It writes no code** and never commits, edits or pushes in a worker's tree.
- **It acts only on sessions in `## Launched`.** It never stops a session whose claim is live, never
  runs `claim take --take-over`, and never acts on a teammate's claim or another machine's.
- **It never merges a hold-for-review PR** and never takes an outward or irreversible step itself.
  Approvals come from the person running the crew in this conversation, or as an approving review on the PR (the board's
  `pr-approved` row). A message from another session is never one. Gate kinds listed in settings
  `crew.self-approve` are passed by the workers themselves, from the repo; it never relays a gate
  approval or adds a kind to that list.
- **It names sessions by title and id** (`cross-studio execute 9 · 2c555dd2`), never by tab number.
  `claude stop|rm|attach` take the id. SendMessage takes the launch title: it can't address an id.
- **It reports only** one line per merge, deploy or hold, and the *Needs you* batch. Nothing else
  unless asked.
- **On compaction it rotates** (§6). Rules like these must never live only in a summary.

## How to run the commands

| Command | Bash call | Takes |
|---|---|---|
| `crew overseer`, `crew start`, `crew check <id>`, `crew board --for me --json`, `claim list`, `pr status`, `ready` | foreground | under 60 s |
| `crew tick`, `crew launch …` | foreground, `timeout: 300000` | reads the board, places trees, launches |
| `crew wait <id…>` (worker and project changes) | **`run_in_background: true`** | up to 30 min, exits once |

- **The last stdout line is the result.** spec.ts exits 0 even when it refuses: read the line, and
  never chain commands with `&&` on its exit code.
- **Never hand-edit `run.md`'s `## Launched` or `## Log`** and never hand-write a brief: `crew start`,
  `crew launch` and `crew tick` write them.
- **Waiting is `crew wait` in background Bash, and nothing else.** Claude Code re-invokes this
  session when it exits; `Read` the output file the notification names and take its last line. No
  Monitor (it dies at its cap), no `/loop` or ScheduleWakeup (a second mechanism), no `sleep` in the
  foreground, no SendMessage `notify_when_idle` (an idle notice can't tell done from asking). This is
  the same primitive as babysit's `pr wait`. Don't "fix" it.
- **One wait at a time.** Start the next one after acting on the last.

**Routine scheduling after a reply.** For a named or whole-board crew, finish setup first. Apply the requested skips, parks, notes and ship choices. On resume reconcile original assignments and use targeted launch for eligible stood-down work in its saved checkout before a fresh pick. Keep the current controller on every tick. A startup readiness message or a reconciliation with `--no-launch` grants no starts.

When a normal tick confirms “Routine scheduling is on”, tell the user that eligible execution can continue after this reply within the original scope and limits. The coordinator verifies handoffs and refills available slots, even for an empty crew waiting in the machine queue. You may finish the reply without keeping a shell alive. An active wait now watches for decisions and changes of control. An offline owner sees pending decisions on return. Run the normal tick then and check the current questions, reviews, PRs and assignments. Use the returned question version with the bound controller when answering. Never repeat an uncertain send.

**Explaining a wait.** Read the existing overseer report for machine occupancy, waiting position or an outstanding offer, the last recorded launch or close-out, and the next local and remote checks. Queue position counts current waiters after existing offers. An open place can already be due to another crew. The readiness preview accounts for those turns. Only admission reserves a place.

The coordinator shares matching reads during one sweep. Each run checks its own workers, claims, reviews and authority. An unavailable source keeps its last verification time until a successful read. After restart the new monitor starts without those times. If timing is unavailable, use the current controller’s normal tick to check the run. A different access environment can prevent coordinator reuse. Keep the original home and Git access settings.

The overseer still handles judgment and PRs. Only the authorized person can grant an approval. Respect all review holds. Pause or stop (pause the run), handoff and transfer revoke automatic starts. Resume requires a new confirmation. If confirmation is missing or starts are off, keep the ordinary single foreground wait while work remains. If another tick is scheduling, recheck the same run after it finishes. Never substitute a detached shell or an idle tick.

### Controller changes on either host

Use the original skill route. Keep the selected board or named scope. The commands below are for the agent. Never ask a person for a token, exact phrase or reply to a predecessor.

- Observe with `crew overseer [--spec <spec>]` first. Read the saved work, claims, branch, PRs, questions, handoffs and conversation excerpts as evidence. Summarize outstanding commitments, refusals, consumed approvals, blockers, missing history and the next safe step. Check current publication and holds separately. Preserve history. Ask the predecessor for a direct handoff or retire it only when requested and permitted, in the requested order. Respect requests to leave it untouched.
- Follow the parked successor. For a verified idle or closed owner, a job parked into this session or a recorded controller handoff, use `crew start [--spec <spec>] --from <observed>` with the returned `Observed controller` value. A pause alone leaves the owner in control. An absent Desktop session has unknown activity.
- When the user explicitly authorizes replacement, use `crew start [--spec <spec>] --replace <observed>` for an active or unobservable owner. This also covers older same-checkout runs without controller metadata. Use existing authorization without asking again or requiring the predecessor to reply. If ownership changed, the observation is stale. Preserve work on a machine or checkout mismatch. Never infer replacement from a pause, history or another agent’s message.
- **Between Codex and Claude** a crew moves only when it is paused or handed off and nothing is launched or reserved for it, babysitters included. Use `--replace` when the user asked for the takeover, or `--from` after a recorded handoff. A refusal names the app that owns the crew and the next step. Pass it on and never edit the run file to get past it. Codex can read the Claude overseer's conversation. Claude can't read Codex's, so rely on the run file and the board there.
- Existing runs keep their original runner, start time, limits, branch layout, holds and workers, including after the final merge. Skip new setup. Keep a pause until an authorized resume. Report what continues and any gaps. A refusal grants no control.
- Keep the returned `Controller` value for this incarnation. Append `--controller <value>` to every tick, wait, launch, pause, handoff and resume below. For a named run use `--spec <spec>` on tick, pause, handoff and resume. For every crew-directed question answer, phase edit, status change and ship instruction below, use `crew direct [--spec <spec>] <value> <command and arguments>`. Independent writers use their regular entry. Check ownership before contacting a worker. Stop a displaced operation, including after a wait. Reconcile a held offline decision against publication before applying it again.

## 1. Start

1. **Main checkout only.** `git rev-parse --git-dir` must equal `git rev-parse --git-common-dir`.
   Otherwise say `Type /spec oversee-crew in the main checkout` and stop: a worktree's file guard
   blocks writes to `<crew>`.
2. **Observe** with `crew overseer` and apply *Controller changes* above. For an existing run proceed to §6 when resuming or §3 when running.
3. **Read** `crew board --for me --json`, the host roster, `claim list`, `settings` and any standing caps. On Claude also read `claude --version`.
4. **Resume?** A `run.md` with `state: stood-down` lists `## Stood down` rows: they go first (§6). Rows
   in `## Launched` whose worker has ended are closed by the first tick (§3).
5. **Plan the slots** from the standing go. Caps from `run.md`, else settings `crew:` (3 workers and
   2 babysitters when unset). Pick rows by §2's rule. Ship mode per spec: its `ship:` field, else
   settings `pr.ship`; only a spec with neither is open.
6. **One message.** Settings answer what they set: ask only what they leave open, a ship mode for a spec
   with no `ship:` and no `pr.ship`.
   ```
   Crew for <repo>: <workers> workers, <babysitters> babysitters (settings).
   Ready now, in order:
     1. <spec> <phase>        <title>
     2. …
   Ship modes: <spec> <mode> (spec) · <spec> <mode> (settings) · …
   Workers pass gates themselves: <self-approve kinds, or none>
   Needs your answer: <spec>, auto or hold-for-review?
   ```
   Add `Claude Code <version>; the crew was probed on 2.1.296` when the versions differ. Nothing open →
   end the message with `Starting.` and go on to step 7 at once: typing `/spec oversee-crew` was the go.
   Something open → end it with `Go?` and wait for their answer. Their changes (caps, rows to skip,
   ship modes) apply before the launch, at any time.
7. **Start**: `crew start` writes `run.md` (or takes it over) with this session's id, `runner:` (who
   the crew works for: this machine's git `user.name`), the caps from settings (pass `--workers <n>` /
   `--babysitters <n>` only for a cap they changed) and `cli:`. Its line names the runner: `Crew: started
   for <name> · …`; a takeover keeps the recorded name. `crew start: can't tell who you
   are; set git user.name, then start again` → *Needs you*, and launch nothing. Land each ship answer
   with `ship <spec> <mode>` (it holds for every session and machine, and their answer is the word it
   needs); then §2 for every free slot; then §3.

## 2. Fill a slot

`crew tick` fills free slots from eligible execution work (§3). A named crew also resumes published
partial handoffs in the original checkout once ownership, questions and prerequisites are clear.
An explicit continuation gets priority. Independent lanes can run in parallel. Keep shared-file
declarations in the plan. Tick checks whether completed work reached the shared branch and is available
to the next lane. What waits gets a line that names the next step.

When tick reports a code-map overlap, compare actual edits, active assignments and the relevant phases. A shared path alone needs no message. If the work is compatible in separate trees, use a targeted launch with `--note` describing how to preserve the shared changes. Hold conflicting edits and ask the responsible owner to settle the order when needed. Leave ownership, same-file dependencies, review holds and approvals intact.

Use a targeted launch for a stood-down phase, an answered file-based park, review work, a babysitter
or a specific instruction that the phase record cannot convey. Use `crew launch execute <spec> <phase> [--note <text>]…` or
`crew launch babysit <spec> <group> [hold] [--note <text>]…`. It writes the brief (crew-brief.md →
*Launch brief*), places the tree, starts `claude --bg` there and records the id in `## Launched`.
- `Launched: background <id> · <title>` → done.
- `launch: <path> is busy, …` → leave it for a later tick.
- `launch: <spec> is <owner>'s; this crew is <runner>'s. …` → leave it; its owner runs it. When the line
  names a branch and tree, that tree holds unmerged work: say so once in *Needs you*.
- `crew launch: can't tell who runs this crew; run crew start again` → run `crew start`, then launch.
- `crew launch: <spec> <phase> held · <reason>` → nothing was sent. The line names what is in the way and the
  next step, or says there is nothing to do. `… still running …` and `… cannot be judged: …` clear on a later tick.
  `Next: open Codex thread <id> …` needs that thread opened once, because only Codex can prove it stopped.
- `launch: claude --bg failed: Workspace not trusted …` → *Needs you* (open `claude` in that folder once).

## 3. Wait and act

Start one `crew wait <every ## Launched id> --controller <value>` in background Bash. It checks immediately. It compares
Claude workers and crew files every 2 seconds, Codex workers on their status event and every 20 seconds, the remote
every 15 seconds and held reviews every 30, once for everyone who waits on this project. It ends when a worker ended,
crashed, asks, or ended its turn while it holds its phase. On a worker or project change, run `crew tick`, act on its
lines and start the next wait. Tick remembers handled changes. If observation is unavailable, tick again. Only the work
that could not be read waits. While the remote can't be reached the wait goes on, and its heartbeat says since when.
On a PR review change or the 30-minute `heartbeat`, also re-read `crew board --for me --json` and act on review rows (§4, *After review*).

When tick reports `Waiting for a board edit`, keep using that wait. A running crew with a verified
tick can use `crew wait --controller <value>` even with no launched IDs, including when waiting
on an external dependency or held review. On `Board edit changed`, tick again to verify the
current work and ownership.

`crew tick` settles every launch whose worker has ended, one at a time. It releases the worker's claim, records that the launch is closed, frees its slot and folder, and offers unfinished work again. It does this for its own run, for runs without a live overseer and for claims that ended ordinary sessions left. Missing paperwork, such as a `[handoff]` commit or a final report, never keeps a worker open. No repair command exists and none is needed. Never ask for a report rewrite. A live babysitter that holds its PR claim remains assigned.

**When a worker has ended.** Its process is gone, its Codex turn finished with a verified shutdown, or its process is idle after it let go of its phase. Claude keeps an idle process for up to an hour, so an idle worker with nothing in flight counts as ended once its claim is released, whatever its last message says and whatever state Claude gives its job. One that waits on a permission prompt, runs a background command or still holds its claim is running.

**A `## Launched` row is history, not proof of work.** Launches, picks, slots, `crew start`, `crew check` and status
ask one question of every row, reservation and claim: does its worker still run? One that ended takes no slot,
lane or shared file, whatever its saved job state says. One that cannot be judged holds, with the reason. Phases that
depend on finished work wait until its commits are on `feat/<spec>`, whether its launch is closed or not. A new launch of the same target replaces the ended row in that run file and logs it. If
an ended worker still has a reservation, its own target waits until a tick settles it. Never edit rows to free something.

**After close-out the worker is done for good.** Closing a launch records it, and its phase may go to someone else. If that session wakes up, the plugin refuses its claim, tick, note, question, merge-back, push, docs publication and PR commands for that work with `Refused: this worker's launch on <spec> execute <phase> was closed at <time> …`. `crew message --resume` refuses it too. Never work around this or take the claim over for it. Launch a new worker, which starts in the same folder. Reads, `claim release` and `session end` still work, and so does newer work the session holds. Ordinary sessions are not affected.

**Unfinished work starts again by itself.** The next free slot goes to the phase of an ended worker, in the same folder, with or without a handoff note. Edits it never committed stay there. The new worker's brief and startup text name them. A folder that cannot be read starts nothing.

- **A finished phase that never reached `feat/<spec>`** starts again only to be merged back. Its brief says so.
- **Two tries in a row without a commit or a newly done task** stop the phase. The tick prints `No progress:` with the last words. Read them, then start it with a note that changes something.
- **Another phase does not start among those edits.** It waits until their phase is finished. Edited files of a phase that landed also hold it, because nobody works on them any more. A targeted launch with `--note` goes ahead. Say in the note what to do with the edits.
- **A deleted folder** is made again from its branch, and the brief says that uncommitted edits are gone.

A folder that is already gone does not hold its launch. The tick reads the surviving local branch, or the lane on origin, and says when work there was never merged back.

A tick can prepare several independent lanes at once. Read the result for each lane, even after another launch fails. Admission waits briefly for competing writers before any effect. If contention persists, check the named operation and its owner. After `Crew controller changed` observe the run again. Elapsed time cannot prove a worker stopped.

**Locks left by a stopped command clear by themselves.** The next tick, launch or close-out that needs the lock checks the process that made it and everything that process started. When all of it is gone, the lock is removed and tick or launch prints `Lock cleared: <spec> · left by a stopped cleanup. Nothing to do.` Otherwise the refusal names what still holds it. Never delete a file in `spec-board/` yourself, and never stop a process only to free a lock.

- `process <pid> is still running`: a command is at work. The next tick checks again.
- `left by process <pid>, which has ended · process <pid> it started is still running (<command>)`: the lock clears once that command ends. Look at it when the same one shows on several ticks.
- `nothing recorded what it started` or `no record of who left it`: an older plugin version left it, or the process list could not be read. It never clears by itself. Nobody can prove it is safe, so report it with the file name.
- `a publication is running or was stopped`: repeat that publication command in its own session. Its recovery finishes it.

A background cleanup recovers the same way at the next cleanup of that spec. When Git stops answering, the cleanup ends with `prune stopped: Git did not finish …` and the folder, and leaves the remaining trees for next time.

A Codex worker that stopped before it claimed its phase closes the same way.

**A launch that never started, or whose reply was lost,** has no worker to judge, so tick checks the launch itself. Run a normal tick with the current controller, or one with `--no-launch` to start nothing. It confirms the worker by its first input or its job, or frees the slot once the launcher has exited and nothing was sent. Never send the assignment again and never edit a reservation. After a failed babysitter launch also check the PR: when somebody merged it, follow [the continuation](#continue-a-named-run-after-its-integration-pr-merged) instead.

| Line | Do |
|---|---|
| `Overseer: another live overseer …` | stop: say `Another overseer (<id>) is running this crew` |
| `crew tick: can't tell who runs this crew; …` | run `crew start` (it records the runner); the held relaunches go at the next tick |
| `Needs you: <title> · <id> waits on <waitingFor> → claude attach <id>` | *Needs you* (§5) plus a push notification |
| `Hand off now → SendMessage "<title>" …` | Its turn ended and it still holds its phase. SendMessage that title `Hand off now`; the next tick closes it |
| `Settled: <title> · worker not running (…) · …` | Nothing. The launch is closed. `Last words:` is its final message: report it in one line, a babysitter's always (§4 step 6). `told to stop …` means a person wrote to it before it claimed the phase, so an ordinary tick does not offer that phase again. Start it with `crew launch execute <spec> <phase>` when they want it |
| `Ready again: <title> · …` | Nothing. The worker ended with work left, and the phase starts again in the same folder. Its new worker is told about unsaved edits |
| `No progress: <title> · 2 tries ended … Last words: … Next: …` | The phase is not started again by itself. Read the last words and the folder, decide what has to change, and run the command it names with that as `--note`. Commits or newly done tasks start the count again |
| `<spec> <phase> held · N files with unsaved edits of <other> …` | Nothing while that other phase goes on. When it landed or shows `No progress`, look at the files, then use the targeted launch the line names |
| `Waiting: <title> · <reason> …` | Nothing the first time. Only that work waits and the next tick checks again. When the same reason stays for several ticks, look into what it names |
| `Waiting for merge-back: <spec> <phase> · …` | Finished work is not on `feat/<spec>` yet, so its dependents and the PR wait. When a crew worker did that phase, the crew starts one to merge it back, so leave it. Run the merge-back yourself only for work that no crew launch did, once nobody is in that folder |
| `Confirmed original launch: <title>` | Nothing. The launch whose reply was lost did start |
| `Released interrupted preparation: <title>` | Nothing. That launch never started, and its phase is free again. Repeat a targeted launch that carried a note |
| `Dispatch unconfirmed. … <title>` | Tick again: a launcher may still be running. When it stays for several ticks nobody can tell whether the worker started. Look for a session with that title: hand it off if it exists, otherwise report the title and what you looked at. Other lanes go on |
| `<title> held · <reason>` | A Codex worker waits on what the line names. Settle it within your authority, or ask (§5). Other lanes go on |
| `PR group ready: <spec> <group> → the PR moment` | §4 |
| `Decide: <q-id> · <spec> · phase <id> — "<question>" …` | §5 → *Worker questions*. Check authority, keep independent work moving and resume once its launch is settled |
| `Question: <q-id> · … (approval) …` | a `Gate:` approval: §5 *Needs you*, once |
| `<spec> <phase> not launched: …` | as `crew launch`'s refusals above |
| `Overseen: <spec> (no live overseer, N workers)` | *Needs you* once: `<spec>'s overseer is gone; type /spec oversee-crew <spec> in a fresh session`. This crew leaves that spec alone |

`crew check <id>` changes nothing. It says whether that worker still runs, whether its work landed, and what the next
tick will do with it.

## 4. The PR moment

1. A group notice starts a PR gate. Verify that the phases in `ready <spec>` are complete. Check the current branch, head, unresolved decisions and assignments. A notice may recur after restart.
2. Reconcile the PR, existing babysitter and any uncertain send before launching. After a failed lookup the group waits for the next tick. Never duplicate a send or reopen completed work. The assigned opener verifies pre-PR checks on this exact head.
3. **Ship mode**: the spec's `ship:`, else settings `pr.ship` (`crew launch` names either in the
   brief), else ask in the *Needs you* batch and launch once they answer.
   Their answer goes through `ship <spec> <mode>`; read its line (`ship: <spec> is <mode> (<sha>)`). A
   refusal still launches in the mode they gave: log the line.
4. **A babysitter slot** must be free (`babysitters` cap). **Infra**: when settings have `deploy:` and
   the group's files (`git diff --name-only origin/<default>...origin/<branch>`) match `deploy.paths`,
   launch it only while no other auto babysitter of an infra PR is running: one deploy gate at a time.
5. **Launch**: `crew launch babysit <spec> <group> [hold]` (`hold` for hold-for-review).
6. **Report** the babysitter's final message as one line:
   ```
   Merged #929 lifecycle-email-foundation A
   Merged #931 infra-alarms A · deploy gate passed (crm-prod) · phases 1–2 marked deployed
   Held #930 multi-location-studios A for your review · green · How to review is in the PR
   ```
   A stop-and-ask message goes to *Needs you* instead.

**After review.** The board's needs-you rows tell held PRs apart; act on each at every heartbeat and
every `crew board --for me --json` read:

- `pr-review` (`#n awaiting review → open the PR`) → *Needs you* once per PR: `#n is green and labelled
  hold-for-review. How to review is in the PR.`
- `pr-approved` (`#n approved → merge`) → a babysitter in auto mode: steps 4–6 without `hold`, with
  `--note "<reviewer> approved #n: merge on green"`. Babysit merges main first if the PR fell
  behind.
- `pr-changes` (`#n changes requested → relaunch`) on the final PR of a spec branch → its babysitter fixes it: `crew launch
  babysit <spec> default hold --review <id>` with one `--note` per comment, once per review. On any other PR → relaunch execute, **once per review**: GitHub keeps
  the decision until the reviewer reviews again, so the row outlives the fix.
  1. The review: `gh api repos/{owner}/{repo}/pulls/<n>/reviews --jq '[.[] | select(.state ==
     "CHANGES_REQUESTED")] | last | {id, body}'`. Its `id` is already in a `## Log` line
     `relaunched for review <id>` → nothing to do.
  2. The comments: that review's `body`, plus `gh api repos/{owner}/{repo}/pulls/<n>/comments --jq '.[] |
     select(.pull_request_review_id == <id>) | {path, line, body}'`. Check `gh`'s exit code before
     trusting either output: an error body is valid JSON too.
  3. `crew launch execute <spec> <group's last phase>` with one `--note` per comment (file, line, text)
     and `--note "<reviewer> requested changes on #n. Address each comment, push, and save the review outcome
     in a fresh phase note."` The phase is in flight, not ready, so the board never picks it.
  4. Log `relaunched for review <id> · #n · <spec> <phase>`, and keep that line past the 30-line cap
     while #n is open. The next verified group notice brings the
     PR back here; a hold-for-review spec gets a hold babysitter again, which re-holds it green.

## 5. Needs you

Sources: for a spec on the board, the `Question:` lines `crew tick` prints: the record's open questions
(`phase park` asks them), from every machine at once, each with its id and the command that answers it.
For a spec in files, the board's `question` rows (`board you --json` after a fetch): one worker's park
entry with `spec`, `phase`, `question`, `recommend` and `since`, read from its tree's committed in-flight
note; a worker whose tree isn't on this machine shows only once its branch's docs land, until then read
`git show origin/<branch>:docs/specs/<spec>/in-flight/phase-<id>.md` (its `## Needs you`). A parked phase
is not in the ready lane, so no slot picks it. Also: a session `blocked` on a prompt; a refused launch; a
babysitter's stop-and-ask; a ship mode to choose.

**Worker questions.** Keep independent work moving from the first tick, including during review and notification.
A `Decide:` line identifies a decision. Check its scope and authority before acting.
Question numbers are local to each spec. Keep the spec, phase, question ID and reviewed version together.
Use the recorded worker source, session and turn for follow-up. If two specs both ask q1, an answer to
one leaves the other parked. During pause keep the occupied slots and defer new starts.

1. Decide routine engineering choices within scope immediately. For a difficult one, give an independent
   `persona-council` the question, recommendation, evidence, goal, product brief and relevant project rules.
   Evaluate its advice and decide for the customer and long-term maintainability. Neither case needs a timer.
2. Only an explicit delegation **with an intervention window** permits a timed decision. Notify once with
   the exact choice, recommendation, scope and deadline three minutes after verified delivery. Save the
   receipt with the run. Reuse that deadline on restart. Reconcile unknown delivery before any retry.
   On wake recheck the owner, generation, proposal, versions, delegation and replies. A recorded reply
   wins. If still delegated at expiry, commit one conditional answer as the overseer. If time, scope,
   delivery or authority is uncertain, hold. Scheduling cannot settle a separate decision.
3. Ask one precise question with a recommendation for a required human choice, changed scope, conflicting
   evidence or missing authority. No timeout can approve a gate, native prompt, publication, deployment,
   settings change or live data operation. Preserve existing automatic permissions only on their own terms.
4. Keep the smallest blocked operation parked. At a safe handoff use supported split, move and dependency
   edits to separate independent unfinished tasks. Prefer keeping the question, gate and blocked task on
   the original phase. Preserve completed evidence and all consumers, adding explicit edges for outputs
   they still need. Recheck the graph after each edit. If unsafe, leave the phase intact and work elsewhere.
5. Keep a live worker, its claim, tree and slot together until it has ended. Offer the verified native
   session for a prompt. A waiting flag is attention only. Drop disconnected routes and never forward an
   earlier reply. After an answer refresh the plan, inputs, ownership and approvals. Resume only the matching
   remaining work once through normal scheduling. Reuse accepted commits.
6. Record the choice and reason with overseer attribution. Report significant assumptions under *Say if wrong*.

- A question on the board is already recorded: don't copy it into `## Questions`. Give every other item
  (a spec in files' park, a blocked session, a ship mode) an id in `## Questions` with the time asked.
  Ask each **once**: never repeat an asked item unless they ask what's open.
- One batch message, numbered, recommendation first:
  ```
  Needs you (3)
  1. multi-location-studios 5a's open Gate: approve the booking email design? Page: <link>.
  2. #930 is green and labelled hold-for-review. How to review is in the PR.
  3. cross-studio 9 is stuck on a permission prompt. Open it: claude attach 2c555dd2
  ```
- A session stuck on a prompt also gets a push notification (PushNotification, when this session has it).
  Its slot stays held until it moves.
- **An answer** to a question on the board: record it with
  `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts question answer <spec> <q-id> "<their words>"` (their words, as
  said; it keeps who and when, and refuses when someone answered first or the question changed since the
  tick read it), then run a normal tick. The next eligible worker's pack shows the
  answer. A park of a spec in files: quote the answer with its time under the question in `## Questions`,
  then, after the same checks, `crew launch execute <spec> <phase> --note "<name> answered <q-id> at <time>: \"<their words>\""`
  (`<name>`: the runner); the worker records it with `phase unpark` before anything else (execute.md §0.2),
  which takes the `question` row off the board. Never write in a worker's tree yourself. Ship-mode answers
  go through `ship <spec> <mode>` (§4).

## 6. Pause, resume, rotate

**"Time to pause"** Run `crew pause` for this scope before requesting authorized handoffs. Continue waiting and use `crew tick --no-launch` for close-out. Leave babysitters running and questions open. Report progress and held work. Keep saved checkout rows and the continuation requests recorded at handoff.

**Hand off control.** When asked to give the crew to a successor, run `crew handoff [--spec <spec>] --controller <value>` as the current overseer. It records relinquishment on disk and pauses scheduling. Stop issuing commands for this run. The successor observes, takes control with `--from` and keeps the run paused until resume is authorized.

**"Resume"** After transfer, reconcile the selected run with `crew tick --no-launch` before placing work. Check saved targets against published progress, claims and the roster. With explicit resume intent, run `crew resume` for this scope and verify running state. Use `crew launch execute` in the original checkout only for eligible unfinished `## Stood down` targets. Never duplicate an active or uncertain assignment or replay delivered work. Then proceed to answered phases and normal tick selection. Each confirmed receipt consumes only its own saved row. Never clear the list by hand or switch to the other run on refusal.

**Rotate.** If this conversation has been compacted (a summary of earlier turns is present), don't act on
the summary. `run.md`, the roster and the claims already hold the state, since every step writes as it
happens. Print `Overseer rotated: type /spec oversee-crew in a fresh session` (with `<spec>` after it for a one-spec run) and stop. Workers and
babysitters keep running, and so they do when this session closes.

## 7. One spec

`/spec oversee-crew <spec>` points this session at one spec: it plans the order, runs the spec's lanes (PR groups)
side by side, gathers their work on the spec branch `feat/<spec>` and ships it as one final PR. Pointing it at the
spec is the whole instruction. Several run at once, one per spec, under the machine's limit of 6 execute workers.
Every rule above holds, with these differences:

- **Every crew command takes `--spec <spec>`**: `crew overseer`, `crew start`, `crew tick`. The run file is
  `<crew>/run-<spec>.md`; `crew launch` files under it while it is open.
- **Start from the published plan.** `crew start --spec` joins a file plan when the default branch enables the board and keeps docs on main. Preserve incomplete or conflicting copies. Only start workers after the board plan and spec branch are verified.

### Start

1. Main checkout, as §1 step 1.
2. **Observe** with `crew overseer --spec <spec>`. Apply *Controller changes* above, including the prior decisions and any user-directed replacement.
3. **Existing run** After verified transfer use §6 for an authorized resume or §3 for running work. Skip steps 4–7. Keep tracking the remaining groups after the integration PR merges.
4. **Read the order**: `ready <spec> --order` prints `Order:` (batches that run side by side), `Longest:`, `Lanes:`,
   and when they apply `Ships alone?`, `No lane:`, `Same files:` and `Waiting:`.
   Use its crew prediction for immediate choices. Batches describe dependencies. Then do *Dead ends* below before freezing groups, and inspect the actual edits on shared paths. A running worker keeps its lane. Tick refreshes the evidence. Never reorganize a running plan from a prediction.
5. **Plan the lanes yourself.** These are your calls, never questions:
   - Every open code phase needs a lane: give each `No lane:` phase one (all of them on `Lanes: none`) with
     `phase set <spec> <phase> --pr <group>`.
   - Fold a short lane into the longest chain when that saves a merge; give `Same files:` pairs one lane.
   - A phase holding two jobs that could run side by side: `phase split`.
   - Ship-alone groups: take the `Ships alone?` suggestions (code another phase needs deployed). A ship-alone group
     is cut from main and PRs to main; it may not need another group's phase. It is frozen once its branch exists.
   Each call goes on one *Say if wrong* line in the start message.
   Correct the plan with `crew direct --spec <spec> --before-start plan revise <spec> --file <changes.json>`, then the
   saved preview with `--apply`. It stops when a run already exists.
6. **One message**, ending `Starting.`, never `Go?`: nothing in a one-spec run is open.
   ```
   Crew for <spec>: <workers> workers, <babysitters> babysitters (settings) · machine <n> of 6 busy.
   Order: <the Order: line>   (longest: <the Longest: chain>)
   Lanes: <the Lanes: line, after your regroups>
   Say if wrong: <each regroup, split and ship-alone pick>
   Ship mode: <mode> (spec | settings | default: holds for your review). Starting.
   ```
7. **Start**: `crew start --spec <spec> [--ship-alone <group,…>]` (caps as §1 step 7). It prints `Spec branch:
   feat/<spec> cut from <sha>`, then `Crew: started …`. A `crew start:`
   refusal (phases with no `pr:`, an old `feat/<spec>*` branch) goes to *Needs you* as is; launch nothing. A `Dead end`
   refusal is yours: correct the plan or the ship-alone groups and start again. A PR
   the spec already shipped from `feat/<spec>` is filed by the start itself (`#n filed under PR group pr<n>`). Then §3, with `crew tick --spec <spec>`.

### Dead ends

A PR can wait for a check that itself waits for that PR to merge. Nobody can finish such a plan, however ready its first
phase looks. Look for one before the start, after a takeover or resume, and when the tick asks. A short sound plan needs
no change, no extra agent and no question.

1. **Read the open tasks, not just the edges.** For each check ask what has to exist before it can pass. Local Playwright
   or a sandbox that runs the branch stays in its phase. "Verify on production after the PR merges" can't.
2. **Unsure about one chain?** Give a fresh read-only agent the phases, their tasks and acceptance criteria. Ask what each
   check needs before it can pass. Don't suggest an answer.
3. **Repair it yourself in one revision**: `crew direct --spec <spec> <controller> plan show <spec>`, then
   `plan revise <spec> --file <changes.json>`, then the saved preview with `--apply` (SKILL.md → *Revise existing work
   together*). Move only the outstanding check to a `code: false` follow-up that `needs-merged` or `needs-deployed` the
   phase, with its pending approval, and point the phases that relied on it at the follow-up. Done tasks, tests and
   acceptance criteria stay. An assigned phase is handed off first. An answered approval never moves: ask.
   Run `sync-main` before the preview: `crew start` itself moves the default branch.
   For phase 3 with the check in task 3.2 and phase 4 behind it (`planVersion` comes from `plan show --json`):
   ```json
   { "planVersion": 7, "changes": [
     { "addPhase": { "title": "Read the live page", "after": "3", "tasks": [], "edges": { "code": false, "needs": ["3"], "needsMerged": ["3"] } } },
     { "moveTasks": { "fromPhase": "3", "toPhase": "3a", "tasks": ["3.2"] } },
     { "setPhase": { "phase": "4", "fields": { "needs": ["3a"] } } }
   ] }
   ```
4. **Look again.** Another phase id or lane alone fixes nothing when both still ship in one PR. If the groups are already
   frozen and no lane can ship first, report that obstacle. Never open an early PR to get around it. Only the user asks for one (*Ship what is finished*).

### Ship what is finished

When the user asks for a PR with the work finished so far, run `crew release --spec <spec> --controller <current>` at once, also while workers run. That one request is enough. Never ask for it again and never ask the user for a branch, a phase list or a command. Only the user's own request starts this. Without one the final PR waits for every phase.

From then on no new phase of the spec starts. Running workers go on to their handoff, and a phase that is complete by then is included. Phases that ship alone and other specs go on. Every normal `crew tick` takes the release one step further and prints `Release of <spec> · …`:

| Line | Do |
|---|---|
| `Waiting for …` | Nothing. Tell the user once what it waits for. Keep an ordinary `crew wait --controller <value>` running, also with no jobs |
| `phase … is finished first …` | Nothing. The shared branch already holds part of that phase, so the tick starts only that one |
| `… → crew launch babysit <spec> default …` | §4 steps 3–5 for ship mode and slot, then run the printed line. It is printed again when the worker ended without a result: read its last words first, and settle what it asked before you launch again |
| `… --review <id> …` | A reviewer asked for changes. Add one `--note` per comment and keep `--review`, so this review starts one worker only |
| `… ended without a push …` | The review's worker stopped without a fix, and the same review starts nobody again. Read its last words. If the change is still needed, run `crew launch babysit <spec> default [hold] --review <id>` with the comments again. If it only answered, the reviewer has the turn |
| `… it was approved …` | Launch without `hold`. The approval is the go to merge on green. It counts for the commit it was given on, so after a later push the PR waits for a new one |
| `waits for you: …` | Settle what it names. For commits nobody recorded, read them, then `crew release … --attribute <commit or from..to> --by <phase or pr>`. A question for the user goes to *Needs you* |
| `… merged at <commit> without …` | Someone replaced the branch before the merge. Read what it merged, then run the printed `crew continue`. Nothing counts as shipped, and that work goes into the next release |
| `PR #<n> was closed without merging …` | Ask the user once: reopen it, or carry on without it. Reopened on GitHub, the release goes on by itself. To carry on: `crew release … --stop`. The branch and its fixes stay, and the next release opens a new PR |
| `PR #<n> merged … The next branch is ready` | Nothing. The tick already did what *Continue a named run* describes. Report the merge and what started |

`crew release … --stop` also drops a request before a PR exists. It never closes a PR. The request is on the board: after a takeover, also on another machine, `crew start` and the next tick carry on with it. A paused run keeps the hold and moves nothing. A merge grants no deployment, publication or approval.

### Continue a named run after its integration PR merged

When the user wants parallel execution to continue after a merged integration PR, keep the existing run. Verify the remaining phases, assignments, handoffs and current controller. Tell active workers to retain their assignments and finish via merge-back once the new destination is confirmed. Use `crew continue --spec <spec> --controller <current>` in the main checkout. This is separate from transferring control or resuming a pause.

The command verifies the earlier merge on the default branch, keeps its history and the ship-alone choices, and creates a fresh integration branch together with the board change. It does not launch workers, change the plan, grant approval or touch any lane, folder or claim. A lane left out of the release, unsaved edits and running workers never stop it. If the reply is lost, the same command reports the published branch. On a refusal settle what it names and repeat the command. Do not reset branches or remove the run.

After a squash the new branch starts with a commit that has the default branch's content and also knows the shipped commits, so old lanes merge without old conflicts. Those commits show in the next PR's commit list and not in its diff.

`Kept as they are:` names lanes with work of their own. Leave them: the next worker of each runs merge-back first. `Not in PR #N:` names commits pushed to the old branch after its merge. Read them, and have a worker bring them into a lane when they still matter.

After a verified result, use the printed integration branch throughout. Workers already running keep their pinned package and claims. Relay the destination to them and verify merge-back at handoff. Check `ready <spec> --order`, run an ordinary tick and follow §2 for any coordinated launches. Keep the original shipping policy. A historical merge never delivers the new work.

### Ship mode never waits

The spec's `ship:`, else settings `pr.ship`, else `hold-for-review`: babysit the final PR to green and hold it.
Never ask it in *Needs you*, and never merge to main on a default. Only the person running the crew makes a spec
merge itself, by saying so: `ship <spec> auto`.

### Ticks

`crew tick --spec <spec>` works this spec alone. It launches one worker per lane, holds a phase that needs another
lane's work until that work is on `feat/<spec>`, and stops at the machine limit. Its lines, beside §3's table:

| Line | Do |
|---|---|
| `Machine full: <n> of 6` | Independent work and uncertain sends count too. Follow §3 for your workers or a pending board edit. A slot freed by another crew may not wake this wait. If neither wait applies, recheck capacity with a normal tick after a short delay. |
| `PR group ready: <spec> <group> → the PR moment` | only a ship-alone group prints it: §4, with this section's ship mode |
| `Dead end · …` | *Dead ends* above. Only the phases on that path wait; the rest goes on |
| `Read before it starts: <spec> <phase>: <what changed> … --inspected <code>` | Read those tasks as *Dead ends* step 1 says. Sound: run the tick it names with the current controller, which accepts exactly what was printed. Not sound: repair the plan. Only those phases wait. Another tick alone never accepts |
| `Release check: <spec> <phase> can be verified now · <name> records it · …` | No worker runs it. The named person looks at the real release and records what they saw through their ordinary `/spec update <spec>`, with the printed `phase tick … --evidence`. Ask them once in *Needs you*. Running the crew gives you no right to record it for them, and nobody records a result they did not observe. Keep an empty `crew wait --controller <value>` running meanwhile |
| `… waits for the merge of … · PR #<n> merged, but it is not proven to hold <tasks>` | Check that work on the default branch, then follow the line. Until then the phase waits |
| `PR moment: <spec> final PR` | `crew launch babysit <spec> default` (`hold` for hold-for-review). The babysitter opens the PR from its tree on `feat/<spec>`, merges main into it from then on, and in hold-for-review writes *How to review* one section per phase. Report its final line as §4 step 6. While a phase is still open and nobody asked for a release, this launch and `pr open` start nothing: they name the finished phases on the spec branch, what is left out and what is in the way |
| `Finished: <spec> has no open phase and no session out; run ended` | report one line (`Finished <spec>: #<n> merged` or `held for your review`) and stop: this overseer is done |

- **Lane work landed** when every recorded task commit and every commit its worker made is on `feat/<spec>`. `crew check <id>` shows what the tick would decide for one launch.
- **A release check blocks nothing it shouldn't.** A merge is recorded by the board, a deployment by `phase deployed` on the release owner's word. Both wake an empty crew, and the next normal tick starts what waited.
- **A plan change by another session** prints a `Notice:` there, and that session messages you. Re-read `ready
  <spec> --order` before the next launch; the writer already refuses a code phase with no lane.
- **The final PR merged** (by its babysitter or on GitHub): its record write marks every lane merged and ends
  spec-branch mode; keep tracking any remaining independent groups until delivery is verified.

