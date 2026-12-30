# Oversee Crew Mode

## Overview

In the main checkout, read the live crew briefing first. Reuse it if supplied. Start a new crew only if none exists. Stay within the requested scope. As a successor, follow the named start and preserve workers, instructions, limits and any pause. A late or superseded owner stops. As continuing owner, supervise workers and babysitters. While paused, handle results without starting new work.

During rotation keep supervising until transfer is confirmed. If it fails and you still own the crew, report why and continue. An explicit crew handoff pauses the crew and gives up ownership without launching a successor.

## Scope and commands

Run only the named spec when given (§7). Otherwise work on the user's specs and unowned ones. Delegate implementation and PRs. Bring reviews, approvals and unresolved decisions to the user.

Crews, workers, slots and questions live in the hub, one database for this computer. Read and change them only through the `crew` commands, which know you by your session.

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

**Extra instructions from the user.** What they say about the work goes through `crew note` with `"forWorkers": true`, never through `--note` or a message you write yourself. Then those at work are told, and each later start reads it in its brief. `--note` is for a fact about that one launch, such as a known red check. `crew message <id> "<text>" [--spec <spec>]` is for a word about the work at hand, sent once ([how it arrives](references/crew/notes.md#a-word-to-one-worker)). A preference grants no permission.

**Check the work against the instructions before you accept it.** When a worker finished, compare it with `crew instructions <spec> <phase or group>`, before its PR group gets a babysitter and before you report a PR as ready. Something is missing: start the phase's work again with that as a `--note`, or tell the babysitter. That a worker was told proves nothing.

**Note what still counts after this turn.** Whenever the user says something that lasts longer than this turn (a wish, a decision, a correction, an order such as "finish this and pause"), save it with `crew note` **before you act on it**. Save what you promise them the same way. The next overseer knows only what is noted, and asks nobody twice. Before you write the note, read [how to save it](references/crew/notes.md). Send each `→ SendMessage "<title>" …` line it prints at once, word for word: only you reach a Claude worker. A note grants no approval.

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

**Routine scheduling.** While a crew runs, a background process keeps ticking for it, also after your reply: it closes ended workers and fills free slots. `crew start`, `crew resume` and `crew tick` start it when it is missing and then say `Routine scheduling is on`. Tell the user once that work goes on after this reply. Without it your own wait and ticks do the same. It never answers a question, handles a PR or grants an approval. What it finds for you ends your wait, and your next tick says it.

**Why is nothing starting?** `crew overseer` shows the busy slots, this crew's place in line, its workers and its open questions. For one spec `ready <spec> --order` ends with what the crew would pick now and why nothing else. The computer has six slots for phases, shared by all crews and people's own sessions. Babysitters take none.

### Crew recovery

Stop the refused action. As the responsible overseer, use the table below and keep supervising eligible independent work. Preserve the original provider, limits, assignments, approvals and review holds. A retry requires changed evidence or a documented correction. Never infer success from exit status.

| What happened | What to do |
|---|---|
| Named startup reports a dependency cycle before launch | Follow [Dead ends](references/crew/dead-ends.md). Leave answered approvals in place. |
| A board change is pending, origin is unavailable or publication is uncertain | Follow [the pending handoff](references/crew/one-spec-release.md#continue-a-named-run-after-its-integration-pr-merged). Look at that change on every wake, also without a notice. |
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

`Launched: background <id> · <title>` is done. `… nobody knows yet whether … started …` is never launched again: the next tick finds out. For every other answer nothing was sent. Read [what a launch answers](references/crew/other-lines.md#a-targeted-launch) before you try again.

## 3. Wait and act

After every start, wake, answer or handover: `crew tick`, act on its lines, then `crew wait` in background Bash. `--no-launch` makes one tick that starts nothing, for a look right after a takeover.

The wait ends when a worker ended, asks or stopped its turn, when a slot, claim or review changed, or when something is left for you. While routine scheduling is on, only the last of these ends it. It also works without a worker, for a crew that waits for a review, a merge or a slot. Whatever it says, tick next, with these exceptions. `another session took this crew over` means stop. `this crew is finished` means that a one-spec crew has ended: read its PR with `pr status` and the remaining phases with `context status <spec>`, report the `Finished` line of §7, stop and don't start it again. On `heartbeat` (30 minutes) and on a changed review also read `crew board --for me --json` (§4, *After review*).

**When a worker has ended.** Its process is gone, its Codex turn finished, or it sits idle after it let go of its phase. A missing note keeps nobody open. One that waits on a prompt, runs a background command or still holds its claim is at work. The tick closes the ended ones and frees slot, folder and claim. No repair command is needed. A cloud worker is closed on our side only (§8).

**Unfinished work starts again by itself**, in the same folder, with or without a note. Edits nobody committed stay there, and the new worker's brief names them. So:

- **Two tries in a row without a commit or a newly done task** stop a phase (`No progress:`).
- **A finished phase that never reached `feat/<spec>`** starts once more, only for its merge-back. Phases that depend on it wait for that.
- **Another phase doesn't start among those edits.** It waits, or you launch it with a `--note` that says what to do with them.
- **A deleted folder** is made again from its branch. The brief says that uncommitted edits are gone.

For a cloud event, follow [cloud responses](references/crew/cloud.md) before generic rows. `The ticks settle it` needs no escalation, however often it appears.

| Line | Do |
|---|---|
| `Settled: <title> · …` | Nothing. Report its `Last words:` in one line, a babysitter's always (§4 step 6). `told to stop …` means that a person stopped it before it began: launch it when they want it |
| `<title> · Say if wrong: … self-approved …` | List it under *Say if wrong* |
| `<title> came to nothing: <reason>` | Check this tick for a replacement and the original attempt for a receipt. Follow [crew recovery](#crew-recovery). Diagnose repeated failures while independent workers continue. |
| `Waiting: <title> · <reason> …` | Nothing the first time. When the same reason stays for several ticks, look into what it names. For a start nobody can confirm, look for a session with that title |
| `Needs you: <title> · <id> waits on <what> → claude attach <id>` | *Needs you* (§5) plus a push notification |
| `<title> held · <what>` | A Codex worker waits on this. Settle it within your authority, or ask (§5) |
| `Hand off now → SendMessage "<title>" …` | It stopped while it still holds its phase. Send that title `Hand off now` |
| `No progress: <spec> execute <phase> · 2 tries … Next: …` | Read the last words and the folder, decide what has to change, and run the command it names with that as `--note` |
| `… waits for an answer to "<question>" …` | A parked phase of a spec in files. §5 → *An answer* |
| `<spec> <phase> held · <reason>`, `… not launched: <reason>` | The reason says what clears it, as in §2. Nothing to do while it only waits for other work |
| `Nobody is at work and nothing new starts …` | Decide the questions that are yours (§5), then tick. Still there: tell the user in one line what ended and what the rest waits for. Name a question they have already, don't ask it again. Finished phases: say that they can ship now, and run `crew release` only when the user asks for it. The tick prints this line as long as it is true, so say it once. Then `crew wait` |
| `PR group ready: <spec> <group> → the PR moment` | §4 |
| `<spec> <group> · reconcile PR #<n> …` | A PR is there already. §4 step 2 |
| `Held PR review changed …` | §4, *After review* |
| `Decide: <q-id> · <spec> · phase <id> — "<question>" …` | §5 → *Worker questions* |
| `Question: <q-id> · … (approval) …` | A `Gate:` approval: *Needs you*, once |
| `<title> has not read what changed in its instructions. → SendMessage …` | Send that line now, word for word, unless you did in the last minutes. It goes away once that worker ran `crew instructions` |
| `… messages from a person are not noted …` | `crew overseer`, then `crew note` (*Note what still counts*). Nothing else waits for it |
| `Nobody can tell whether the worker on … still runs …`, or the same `Waiting: … cannot be judged … crew give-up …` for several ticks | *Needs you*, once: is that session over? `crew give-up …` only on their yes to exactly that. It frees the slot, the folder and the phase |
| `This crew is paused …` | §6. Also a crew that worked before the update can come in paused |
| Any other line | Look it up in [other tick lines](references/crew/other-lines.md#other-tick-lines) before you act on it |

Never delete a file in `spec-board/` or stop a process to free a lock, and delete a folder only on the user's word. `crew check <id>` changes nothing. It says whether that worker still runs, whether its work landed, and what the next tick will say about it.

## 4. The PR moment

On `PR group ready`, `PR moment`, `reconcile PR`, `Held PR review changed`, a release's babysit line or a `pr-…` row of the board, read [the PR moment](references/crew/pr-moment.md) whole before you launch.

One babysitter and one PR per group, and one deploy at a time. Check the work against the instructions first. A named crew without a ship mode holds its PR for review. Never merge a held PR.

## 5. Needs you

On `Decide`, `Question`, `… held`, `… waits for an answer`, a session stuck on a prompt, a refused launch, a babysitter that stopped to ask, an unset ship mode, or when the user answers, read [Needs you](references/crew/needs-you.md) whole before you ask, decide or record. Its parts are [worker questions](references/crew/needs-you.md#worker-questions), [asking](references/crew/needs-you.md#asking) and [an answer](references/crew/needs-you.md#an-answer).

Decide routine engineering choices yourself. Ask the person for the rest once, in one numbered batch with your recommendation first. Save a question that is on no board with `crew ask`. Silence approves nothing. An approval is recorded only in their own words.

## 6. Pause, resume, rotate

**A paused crew** starts nothing new. Workers go on to their handoff, and you keep ticking and waiting. Only the user's word ends a pause, also after a takeover: then `crew resume [--spec <spec>]` and a tick.

For a pause, a handoff, a context warning, a summary or a fresh chat read [pause, resume, handoff and rotation](references/crew/rotation.md) first. Keep supervising until the transfer is confirmed, continue when it fails and you still own the crew, and stop when you lost it.

## 7. One spec

For a named crew [the rules for one spec](references/crew/one-spec.md) count too. Read [its start](references/crew/one-spec-start.md) before the first `crew start`, [dead ends](references/crew/dead-ends.md) when a plan can't finish, and [its releases](references/crew/one-spec-release.md) when the user asks for a PR with the finished work, on a `Release of` line, or when a shared branch was merged. Add `--spec <spec>` except on `crew launch` and `crew check`. The final PR defaults to hold for review.

Launch code only. Leave design for an interactive session. Report a wait with the reason the consumer needs that input. A check still needed by open work, an unanswered approval or a parked question keeps the crew open. A planned ask alone can remain.

Report delivery only after the crew confirms ownership, publication and PR checks. Give the PR outcome and the full `Left:` list, including setup, asks, unused checks and releases still pending. Setup keeps the spec open even after delivery. Call merged work live only with release evidence.

## 8. In the cloud, when the user asks

Open [cloud operations and recovery](references/crew/cloud.md) only on the user's cloud request, inherited cloud work or a cloud event. Recovery never authorizes new cloud work.
