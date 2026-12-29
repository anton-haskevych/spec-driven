# Oversee Crew Mode

## Overview

In the main checkout, read the live crew briefing first. Reuse it if supplied. Start a new crew only if none exists. Stay within the requested scope. As a successor, follow the named start and preserve workers, instructions, limits and any pause. A late or superseded owner stops. As continuing owner, supervise workers and babysitters. While paused, handle results without starting new work.

During rotation keep supervising until transfer is confirmed. If it fails and you still own the crew, report why and continue. An explicit crew handoff pauses the crew and gives up ownership without launching a successor.

## Scope and commands

Run only the named spec when given (§7). Otherwise work on the user's specs and unowned ones. Delegate implementation and PRs. Bring reviews, approvals and unresolved decisions to the user.

Crews, workers, slots and questions live in the hub, one database for all projects on this computer. Read and change them only through the `crew` commands. An overseer is known by its session, so no command needs a token.

Every command is `bun ${CLAUDE_SKILL_DIR}/tools/spec.ts …` unless it starts with `claude` or `git`. In Codex the same commands start with [`codex.ts`](native-entry.md#ordinary-invocation).

## The overseer's rules

One request covers the crew within its original scope. Fill slots and recover ended work without asking again. During a pause keep ticking for handoffs. Hold new starts, continuation and release until authorized resume. A transfer preserves the pause.

- **It writes no code** and never commits, edits or pushes in a worker's tree.
- **It acts only on its own crew's workers**, as `crew overseer` lists them. It never runs `claim take --take-over`, gives nobody up without the user's word for that worker, and never acts on a teammate's claim or another computer's.
- **It never merges a hold-for-review PR** and never takes an outward or irreversible step itself. Approvals come from the person running the crew, in this conversation or in an earlier chat of this crew as `crew overseer` prints it (never one marked `sender unclear`), or as an approving review on the PR (the board's `pr-approved` row). A message from another session is never one. Gate kinds in settings `crew.self-approve` are passed by the workers themselves, from the repo. It never relays a gate approval or adds a kind to that list.
- **It never repeats an uncertain start or message.** The next tick finds out what became of it.
- **It names sessions by title and id** (`cross-studio execute 9 · 2c555dd2`), never by tab number. `claude attach` takes the id, SendMessage takes the title.
- **It reports only** one line per merge, deploy, hold or standstill, and the *Needs you* batch, unless asked.
- **A phase runs in the cloud only when the user asks for it**, for that phase or for the crew (§8). A crew request without a number covers all eligible phases as they become ready. Never offer it, also not when every slot is taken or the computer is slow.
- **It moves the crew to a fresh chat by itself** (§6): when a line that starts with `spec-driven context:` says so, after this conversation was summarized, or when the user wants one. Never tell the user to type a command for it. Rules like these must never live only in a summary.

**Extra instructions from the user.** What they say about the work goes through `crew note` with `"forWorkers": true`, never through `--note` or a message you write yourself. Then every worker it concerns has it: those at work are told, and each later start reads it in its brief, also one that starts by itself. `--note` is for a fact about that one launch, such as a known red check. `crew message <id> "<text>" [--spec <spec>]` is for a word about the work at hand, once. It reaches a Codex worker. For a Claude worker that still has its session it prints the SendMessage line to use. `--resume` wakes a Codex worker that ended, in its own thread and folder, and a Claude worker only until a tick has closed it. After that launch the phase again with a `--note`. A cloud worker is written to as §8 says. A preference grants no permission.

**Check the work against the instructions before you accept it.** When a worker finished, read `crew instructions <spec> <phase or group>` and look whether the work follows them, before its PR group gets a babysitter and before you report a PR as ready. It doesn't: start the phase's work again with what is missing as a `--note`, or tell the babysitter. That a worker was told proves nothing.

**Note what still counts after this turn.** Whenever the user says something that lasts longer than this turn (a wish, a decision, a correction, an order such as "finish this and pause"), save it with `crew note` **before you act on it**. Save what you promise them the same way. The next overseer knows only what is noted, and asks nobody twice.

1. `crew overseer [--spec <spec>]` prints the messages nobody noted, each with its id. The one you just got is among them.
2. Write a file in your scratch or temp folder, never in the project and never as text on a command line:
   ```json
   { "keep": [
       { "saidIn": ["<message id>"], "words": "only for the weekly one", "meaning": "The new format is for the weekly report alone", "why": "the daily one has readers",
         "spec": "reports", "phase": "3", "forWorkers": true, "replaces": ["i4"] },
       { "kind": "promise", "words": "I tell you when phase 3 is live" } ],
     "end": ["i2"],
     "nothingToKeep": ["<message id>"] }
   ```
3. `crew note [--spec <spec>] --file <file>` → `Noted: i5, i6, i2 ended · Told: <title> · Send it yourself, line above: <title>`.

- **Every message shown is named**, in `saidIn` or under `nothingToKeep` ("what is running?", an answer that is on the board already). A note that skips one, or that a new message overtook, saves nothing and prints it. Add its id and run it again.
- **`words`** are copied from the message. Leave them out to keep the whole message. `meaning` is your one-line reading. `why` only when they said it.
- **`spec` and `phase`** say what it is about. Without them it is for the whole crew. A narrower instruction that replaces a wider one counts only in its own place.
- **`end`** is for what is done or taken back. A kept promise ends too.
- **It tells the workers it concerns.** Send each `→ SendMessage "<title>" …` line it prints at once, word for word: only you reach a Claude worker. `Reads it at the start` needs nothing. `Not told yet` names who still follows the older one and why, and the ticks try again.
- An instruction is no approval, and noting one grants nothing.

**"What are you holding me to?"** → `crew instructions [<spec> [<phase or group>]]`. Answer in their words, with the reason and what each one replaced.

**Other overseers** work independently. Slots are shared fairly without talking about them. Write to one only for a concrete conflict, dependency, incident or handover, and say what you need.

## How to run the commands

| Command | Bash call | Takes |
|---|---|---|
| `crew overseer`, `crew note`, `crew instructions`, `crew start`, `crew check <id>`, `crew board --for me --json`, `claim list`, `pr status`, `ready` | foreground | under 60 s |
| `crew tick`, `crew launch …` | foreground, `timeout: 300000` | reads the board, makes folders, starts workers |
| `crew wait [--spec <spec>]` | **`run_in_background: true`** | up to 30 min, exits once |
| `crew rotate [--spec <spec>]` | **`run_in_background: true`**, beside a running wait | until the next chat has the crew, 10 min at most |

- **The last stdout line is the result.** spec.ts exits 0 even when it refuses: read the line, and never chain commands with `&&`.
- **Waiting is `crew wait` in background Bash, and nothing else.** Claude Code re-invokes this session when it exits. Then read the last line of its output file. No Monitor, `/loop`, ScheduleWakeup, foreground `sleep` or SendMessage `notify_when_idle`: an idle notice can't tell done from asking.
- **One wait at a time.** Start the next one after acting on the last.

**Routine scheduling.** While a crew runs, a background process keeps ticking for it: it closes ended workers and fills free slots, also after your reply and while you are idle. `crew start`, `crew resume` and `crew tick` start it when it is missing and then say `Routine scheduling is on`. Tell the user once that work goes on after this reply. Nothing depends on that process: without it your own wait and ticks do the same. It never answers a question, handles a PR or grants an approval. What it finds for you ends your wait, and your next tick says it.

**Why is nothing starting?** `crew overseer` shows the busy slots, this crew's place in line, its workers and its open questions. For one spec `ready <spec> --order` ends with what the crew would pick now and why nothing else, for example `review first`. A targeted launch names the reason for one phase. The computer has six slots for phases, shared by all crews and by people's own sessions. Babysitters take none.

### Crew recovery

Stop the refused action. As the responsible overseer, use the table below and keep supervising eligible independent work. Preserve the original provider, limits, assignments, approvals and review holds. A retry requires changed evidence or a documented correction. Never infer success from exit status.

| What happened | What to do |
|---|---|
| Named startup reports a dependency cycle before launch | Follow [Dead ends](references/crew/one-spec.md#dead-ends). Recheck the corrected plan before starting. Leave answered approvals in place. |
| A board change is pending, origin is unavailable or publication is uncertain | Follow [the pending handoff](references/crew/one-spec.md#continue-a-named-run-after-its-integration-pr-merged). Track the specific change through the next wake even without a new notice. |
| A start or message may have landed | Check the original provider, session and attempt. Preserve the reservation. Never resend while uncertain. If it landed, use the existing worker. |
| A start definitely failed | Check for a replacement and diagnose the named cause. Let the tick schedule eligible work. Repeat a targeted start only after correction and only if still needed. |
| A worker repeatedly fails or needs a person | Inspect the session, setup and last words. Make routine repairs within scope. Hold only affected work. Ask once under §5 for any missing decision. |
| A person stopped a phase, an approval is missing or a PR is held | Respect that stop. No new start, approval, early release or merge follows from recovery. |
| Writer protection, supersession, finished crew or explicit crew stop | Follow the original stop immediately. Leave ownership and saved work intact. |

## 1. Start

1. **Main checkout only.** `git rev-parse --git-dir` must equal `git rev-parse --git-common-dir`. Otherwise say `Type /spec oversee-crew in the main checkout` and stop.
2. Read the live `crew overseer [--spec <spec>]` briefing once, reusing it when supplied. Keep the named scope (§7). A late or superseded owner stops. Follow only the matching path.

- **Continuing owner** → go to §3. Keep a paused crew paused (§6).
- **Existing crew or named successor** → follow [Taking over a crew](references/crew/succession.md). Never start a replacement by default.
- **New board crew** → follow [board startup](references/crew/start.md) only when there is no crew.
- **New named crew** → follow §7 instead of board startup.

**What changes a plan, an answer, a status or a ship mode goes through `crew direct <command>`**, for example `crew direct phase set checkout 3 --pr B`. It makes sure that you still direct the crew.

**`[--spec <spec>]` names a crew on one spec** (§7). The crew of the whole board never adds it, whatever spec a command is about.

## 2. Fill a slot

`crew tick` does it (§3). It first goes on with the phases of its ended workers, in their folders, then takes ready rows in the board's order. Independent lanes run in parallel. What can't start gets a line with the reason.

Use a targeted launch only for work the tick doesn't start by itself: an answered question of a spec in files, a phase somebody stopped, a review or a babysitter.

`crew launch execute <spec> <phase> [--note <text>]…` (`--cloud` only as §8 says) or `crew launch babysit <spec> <group> [hold] [--review <id>] [--note <text>]…` makes the folder, writes the [brief](crew-brief.md#launch-brief) and starts the worker.

- `Launched: background <id> · <title>` → done.
- `… held · <reason>`, `… is busy, …`, `… has a worker already` → nothing was sent. The line names what is in the way and what clears it.
- `… every slot is taken …`, `… has its <n> workers already` → nobody repeats a targeted launch. Try again after each wake. When only this crew's own limit is in the way, raise it by one with `crew start --workers <n>`, launch, and set it back.
- `… is <owner>'s; this crew is <name>'s …` → leave it. When it names a branch and tree with unmerged work, say so once in *Needs you*.
- `… overlaps <spec> on <files>. Inspect the edits …` → look at the actual edits. Compatible in separate folders: launch with a `--note` that says how to keep both. Otherwise let one wait. A shared path alone needs no message.
- `… nobody knows yet whether … started …` → don't launch it again. The next tick finds out.
- `… Workspace not trusted …` → *Needs you*: open `claude` in that folder once.

## 3. Wait and act

After every start, wake, answer or handover: `crew tick`, act on its lines, then `crew wait` in background Bash. `--no-launch` makes one tick that starts nothing, for a look right after a takeover.

The wait ends when a worker ended, asks or stopped its turn, when a slot, claim or review changed, or when something is left for you. While routine scheduling is on, only the last of these ends it. When the last worker has ended and nothing new starts, that is left for you too: the wait says `Nobody is at work …` and what holds the work, once for each time. It works with no worker at all, for a crew that waits for a review, a merge or a slot. Whatever it says, tick next. `Crew changed: another session took this crew over` means stop. `Crew changed: this crew is finished` means that routine scheduling ended a one-spec crew: read its PR with `pr status` and remaining phases with `context status <spec>`, report the `Finished` line of §7 and stop. Don't start it again. On `heartbeat` (30 minutes) and on a changed review also read `crew board --for me --json` (§4, *After review*). An unreachable remote doesn't end it: the heartbeat says since when.

**When a worker has ended.** Its process is gone, its Codex turn finished, or it sits idle after it let go of its phase. What it said last doesn't matter, and no missing note or report keeps it open. One that waits on a prompt, runs a background command or still holds its claim is at work. The tick closes the ended ones, frees slot, folder and claim, and removes the session. A cloud worker is closed on our side only (§8). There is no repair command and none is needed.

**Unfinished work starts again by itself**, in the same folder, with or without a note. Edits nobody committed stay there, and the new worker's brief names them. So:

- **Two tries in a row without a commit or a newly done task** stop a phase (`No progress:`).
- **A finished phase that never reached `feat/<spec>`** starts once more, only for its merge-back. Phases that depend on it wait for that.
- **Another phase doesn't start among those edits.** It waits, or you launch it with a `--note` that says what to do with them.
- **A deleted folder** is made again from its branch. The brief says that uncommitted edits are gone.

**A closed worker that somebody resumes** gets its place back when it is still free. If not, its writes are refused with `Refused: this worker's launch on … was closed …`, and the tick asks to close that session. Never work around it.

For a cloud event, follow [cloud responses](references/crew/cloud.md) before generic rows. `The ticks settle it` needs no escalation, however often it appears.

| Line | Do |
|---|---|
| `Settled: <title> · …` | Nothing. Report its `Last words:` in one line, a babysitter's always (§4 step 6). `told to stop …` means that a person stopped it before it began: launch it when they want it |
| `<title> · Say if wrong: … self-approved …` | List it under *Say if wrong* |
| `Ready again: <title> · …` | Nothing |
| `<title> came to nothing: <reason>` | Check this tick for a replacement and the original attempt for a receipt. Follow [crew recovery](#crew-recovery). Diagnose repeated failures while independent workers continue. |
| `Waiting: <title> · <reason> …` | Nothing the first time. When the same reason stays for several ticks, look into what it names. For a start nobody can confirm, look for a session with that title |
| `Needs you: <title> · <id> waits on <what> → claude attach <id>` | *Needs you* (§5) plus a push notification |
| `Needs you: … was resumed after it ended, and its place was taken …` | *Needs you*: that session has to be closed |
| `<title> held · <what>` | A Codex worker waits on this. Settle it within your authority, or ask (§5) |
| `Hand off now → SendMessage "<title>" …` | It stopped while it still holds its phase. Send that title `Hand off now` |
| `No progress: <spec> execute <phase> · 2 tries … Next: …` | Read the last words and the folder, decide what has to change, and run the command it names with that as `--note` |
| `… waits for an answer to "<question>" …` | A parked phase of a spec in files. §5 → *An answer* |
| `<spec> <phase> held · <reason>`, `… not launched: <reason>` | The reason says what clears it, as in §2. Nothing to do while it only waits for other work |
| `Nobody is at work and nothing new starts …` | Decide the questions that are yours (§5), then tick. Still there: tell the user in one line what ended and what the rest waits for. Name a question they have already, don't ask it again. Finished phases: say that they can ship now, and run `crew release` only when the user asks for it. The tick prints this line as long as it is true, so say it once. Then `crew wait` |
| `<spec> <phase> waits for a slot …` | Nothing. The crew keeps its place in line |
| `Waiting for merge-back: <spec> <phase> · …` | The crew sends a worker when one of its own did that phase. For anybody else's work: `crew launch execute <spec> <phase>`, once nobody is in that folder. It only merges back |
| `PR group ready: <spec> <group> → the PR moment` | §4 |
| `<spec> <group> · reconcile PR #<n> …` | A PR is there already. §4 step 2 |
| `Held PR review changed …` | §4, *After review* |
| `Decide: <q-id> · <spec> · phase <id> — "<question>" …` | §5 → *Worker questions* |
| `Question: <q-id> · … (approval) …` | A `Gate:` approval: *Needs you*, once |
| `Overseen: <spec> (no live overseer, N workers)` | *Needs you* once: `<spec>'s overseer is gone; type /spec oversee-crew <spec> in a fresh session`. This crew leaves that spec alone |
| `Moved to the hub. Restart the other open sessions.` | Printed once, above the result. Tell the user, also what the lines below it name |
| `N workers of the older version still run …`, `… can't be moved to the hub yet: <reason>` | Nobody new starts until those workers end. For one that `stopped and still has its phase`: answer it or send `Hand off now` yourself, or ask the user to close it there. Then `crew wait`, and tick when it ends |
| `These workers run the older version and can't save anything any more: …` | Printed once. *Needs you*: ask the user to close them. Their work stays in its folders, and the next ticks start the phases again |
| `<title> has not read what changed in its instructions. → SendMessage …` | Send that line now, word for word, unless you did in the last minutes. It goes away once that worker ran `crew instructions` |
| `Told <title> what changed …`, `<title> still follows the older instructions: …` | Nothing. The ticks go on trying. The same reason for several ticks: look into it, and check that worker's result yourself |
| `… messages from a person are not noted …` | `crew overseer`, then `crew note` (*Note what still counts*). Nothing else waits for it |
| `Paused by the update …` | Printed once. Tell the user which crews. One goes on only when they say so, with the commands the line names |
| `Nobody can tell whether the worker on … still runs …`, or the same `Waiting: … cannot be judged … crew give-up …` for several ticks | *Needs you*, once: is that session over? `crew give-up …` only on their yes to exactly that. It frees the slot, the folder and the phase |
| `The finished folder … stays: …`, `N finished folders stay: …` | Printed once. Tell the user which folders and what is in them. Delete one only when they say so ([retained folders](references/tools/worktrees.md#trees)) |
| `This crew is paused …` | §6. Also a crew that worked before the update can come in paused |

`a command of an older version is still writing here · <file>: <why>` comes from a move out of old files. Try again, and restart that session if it stays. Never delete a file in `spec-board/`, and never stop a process only to free a lock.

`crew check <id>` changes nothing. It says whether that worker still runs, whether its work landed, and what the next tick will say about it.

## 4. The PR moment

1. **Check the group.** Its phases are complete in `ready <spec>`, no question is open, nobody is assigned and the work follows `crew instructions <spec> <group>`. The babysitter checks the pre-PR list on the exact head.
2. **Is there a PR already?** Look at it and at the babysitters in `crew overseer`. One still runs: leave it. None runs and the PR is open: go on with step 3, the new one continues that PR. It waits for a reviewer: *After review*. Merged or closed: `pr status <n>`. Never open a second PR or reopen completed work.
3. **Ship mode**: for a named crew apply §7, including its default hold. For a board crew use the standing ship mode from live `context status <spec>`, including settings fallback. Only when unset ask in the *Needs you* batch and launch once they answer. Record the answer with `crew direct [--spec <spec>] ship <spec> <mode>`. Stop on refusal.
4. **One deploy at a time.** When the published settings have both `deploy.paths` and `deploy.gate` and the group's files (`git diff --name-only origin/<default>...origin/<branch>`) match `deploy.paths`, launch only while no other auto babysitter of such a PR runs.
5. **Launch**: `crew launch babysit <spec> <group> [hold]` (`hold` for hold-for-review).
6. **Report** the babysitter's last message as one line. A stop-and-ask message goes to *Needs you* instead.
   ```
   Merged #929 lifecycle-email-foundation A
   Merged #931 infra-alarms A · deploy gate passed (crm-prod) · gate recorded for phases 1–2
   Held #930 multi-location-studios A for your review · green · How to review is in the PR
   ```

**After review.** The board's needs-you rows tell held PRs apart:

- `pr-review` → *Needs you* once per PR: `#n is green and labelled hold-for-review. How to review is in the PR.`
- `pr-approved` → a babysitter without `hold`, with `--note "<reviewer> approved #n: merge on green"`.
- `pr-changes` → one worker per review, also when it ended without a push: read its last words then. GitHub keeps the decision until the reviewer looks again, so the row outlives the fix.
  1. The review: `gh api repos/{owner}/{repo}/pulls/<n>/reviews --jq '[.[] | select(.state == "CHANGES_REQUESTED")] | last | {id, commit_id, submitted_at, body}'`. When `commit_id` is no longer the PR's head, the fix is pushed and it is the reviewer's turn. A babysitter in `crew overseer` that ended after `submitted_at` has had this review already. Its comments: `gh api repos/{owner}/{repo}/pulls/<n>/comments --jq '.[] | select(.pull_request_review_id == <id>) | {path, line, body}'`. Check `gh`'s exit code: an error body is valid JSON too.
  2. The final PR of a spec branch: `crew launch babysit <spec> default hold --review <id>`. Any other PR: `crew launch execute <spec> <group's last phase>`, with the extra note `<reviewer> requested changes on #n. Address each comment, push, and save the review outcome in a fresh phase note.` Both take one `--note` per comment (file, line, text).

## 5. Needs you

What can need a person: an open question on the board, a parked phase of a spec in files, a session stuck on a prompt, a refused launch, a babysitter that stopped to ask, a ship mode.

For a spec on the board the tick prints the open questions of every computer, each with the command that answers it. For a spec in files they are the board's `question` rows (`board you --json`), read from the worker's tree. A worker whose tree isn't on this computer shows only once its branch's docs land: until then read `git show origin/<branch>:docs/specs/<spec>/in-flight/phase-<id>.md`. No slot picks a parked phase.

**Worker questions.** Keep independent work moving meanwhile. Question numbers are per spec, so always name spec, phase and question together, and answer with the `--if-version` the tick printed.

1. **Decide routine engineering choices** within scope at once. For a hard one give an independent `persona-council` the question, recommendation, evidence, goal, product brief and project rules. Weigh its advice and decide for the customer and for maintainability.
2. **Ask the person** one precise question with a recommendation when the choice is theirs, the scope changes, the evidence conflicts or authority is missing.
3. **A decision by silence** needs their explicit delegation *with* a time to step in. Tell them once the exact choice, recommendation, scope and a deadline three minutes after the message arrived, and save that as a promise with `crew note`. At the deadline look again: a reply wins, and any doubt about time, scope, delivery or authority means hold. Silence never approves a gate, a prompt, a publication, a deployment, a settings change or an operation on live data.
4. **Park as little as possible.** At a safe handover split off independent unfinished tasks with the plan commands. Question, gate and blocked task stay on the original phase. Keep finished evidence, and give every consumer an explicit edge. If that isn't safe, leave the phase whole and work elsewhere.
5. **Record** the choice and reason with the command the tick printed. `crew direct … question answer` writes it as yours, so nobody takes it for an approval. List what matters under *Say if wrong*.

**Asking.** One batch message, numbered, recommendation first. Ask each thing once, unless they ask what is open.

```
Needs you (3)
1. multi-location-studios 5a's open Gate: approve the booking email design? Page: <link>.
2. #930 is green and labelled hold-for-review. How to review is in the PR.
3. cross-studio 9 is stuck on a permission prompt. Open it: claude attach 2c555dd2
```

A session stuck on a prompt also gets a push notification (PushNotification, when this session has it). It keeps its slot.

What is on no board is saved with the crew, so a successor sees it: `crew ask [--spec <spec>] "<question>" [--about <spec> --phase <phase>]`, and `crew answer [--spec <spec>] <number> "<their words>"`. A phase named there starts nobody until it is answered, and a one-spec crew can't finish while one is open.

**An answer.** In their words, as said, then a normal tick:

- **On the board**: `crew direct [--spec <spec>] question answer <spec> <q-id> "<their words>" --their-words --if-version <v>`. Without `--their-words` the answer is your own, and an approval is refused. It is also refused when somebody answered first or the question changed. The next worker's pack shows the answer, and a cloud worker that waits for it gets it with the next tick.
- **A spec in files**: save the park's question once, word for word, when you ask it: `crew ask "<question>" --about <spec> --phase <phase>`. When they answer: `crew answer <number> "<their words>"` for that same question, then `crew launch execute <spec> <phase> --note "<name> answered <question> at <time>: \"<their words>\""`. The worker records it with `phase unpark` first. Never write in a worker's tree yourself.
- **A ship mode**: §4 step 3.

## 6. Pause, resume, rotate

Follow [pause, resume, handoff and rotation](references/crew/rotation.md) on those requests, a context warning or a summary. A pause survives transfer. Keep supervising until confirmed transfer, continue on failure if still owner, and stop on loss of ownership.

## 7. One spec

For a named crew read [one-spec operations](references/crew/one-spec.md) before the first scoped command. Add `--spec <spec>` except on `crew launch` and `crew check`. The final PR defaults to hold for review.

Launch code only. Leave design for an interactive session. Report a wait with the reason the consumer needs that input. A check still needed by open work, an unanswered approval or a parked question keeps the crew open. A planned ask alone can remain.

Report delivery only after the crew confirms ownership, publication and PR checks. Give the PR outcome and the full `Left:` list, including setup, asks, unused checks and releases still pending. Setup keeps the spec open even after delivery. Call merged work live only with release evidence.

## 8. In the cloud, when the user asks

Open [cloud operations and recovery](references/crew/cloud.md) only on the user's cloud request, inherited cloud work or a cloud event. Recovery never authorizes new cloud work.
