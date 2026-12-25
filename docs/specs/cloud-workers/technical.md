# Cloud Workers: Technical

Paths under `skills/spec/tools/`. Line numbers are 2.102.0. The rule behind all of it: a cloud worker goes through the crew's own
lifecycle, message slot, host interface and step runner. New are only reading commits, starting in a terminal, the brief, and carrying
work home.

## Commit notes (the contract)

```
Slot rules skip days the host is away

Spec-Task: 9.2.3
Co-Authored-By: Claude <noreply@anthropic.com>
```

| Note | On | Meaning |
|---|---|---|
| `Spec-Session: <id>` | the first commit: empty, pushed before any work. Without the id when the machine doesn't show it | the start arrived, and how to write to it when its answer was lost |
| `Spec-Task: <task id>` | the commit that finishes a task | several lines allowed. On an empty commit: the task needed no change, and the body says why |
| `Spec-State: parked` | its own commit, may be empty | the body holds the question and a recommended answer |
| `Spec-State: done` | the last commit | the body holds the result line of each check that ran |
| `Spec-Ack: <n>` | the first commit after message n, also a merge | the message arrived. A number it had before is confirmed again and the work isn't done twice |

- **The branch names the launch**, so no commit has to.
- **Range:** `git log --reverse --first-parent <base>..<tip>`. A commit without notes is never a problem: merges usually have none.
- **Merging** is always `--no-ff`, and always into the worker's own branch. A fast-forward would put other people's commits, with their notes, into this worker's own line.
- **All notes stand in the last paragraph**, together with `Co-Authored-By`. Git reads no other (tried: a blank line between them hides
  the notes without a word). A line that starts with `Spec-` elsewhere is a problem the worker is told about.
- **Format:** one `%(trailers:key=…,key=…,unfold,separator=%x1f)` for all four, with their names, which Git reads in any case. Records begin
  with `%x1e`, as in `record/git-history.ts:21`.

**Tried with a real cloud worker** on December 23, in this repo (`research/phase-3/2026-12-23-cloud-trial-in-this-repo.md`): it pushed to the
`cloud/…` branch we named, wrote every note right, parked, got its answer and finished. Three things to build for:

- Its own id reads `cse_<x>`, while the start prints `session_<x>` and messages go to that form. Compare and send by `<x>`.
- The plugin's skills are not on the machine, and another project's checkout has none of its files either. So the brief carries the rules whole.
- A refused push can end with `Everything up-to-date`. Only its exit code counts.

## `crew/rules/cloud-report.ts` (pure)

```ts
interface CloudReport {
  // In the order they were pushed, each with the first commit that names it.
  tasks: { id: string; sha: string }[];
  state: { kind: "working" } | { kind: "parked"; question: string; sha: string } | { kind: "done"; checks: string; sha: string };
  session?: string;
  acknowledged: number;
  // The last words, for whoever goes on.
  lastBody?: string;
  problems: string[];
}
readReport(commits, { phase, phases, answered? }): CloudReport
```

- **Done** counts only at the tip, with every open task named and the results of the checks in its message. `Gate:` tasks are left out of that
  check and asked as their own question. A done that holds also ends a park.
- **Parked** ends when the answer is confirmed. The commits can't tell the answer's number from any other message's, so the caller passes it
  from the row (`asked`) as `answered: { sha, number }`. Without it a park stays.
- **Tasks:** an unknown id or an approval is a problem, never a tick. `phases` are all phases of the spec: a task of this phase that moved
  away is followed, one that always belonged to another phase is a problem.
- **Problems** are for the worker to hear and change nothing else. A misplaced note stops being one once a later commit says it properly. A
  branch that doesn't begin with `Spec-Session` is one too: merging it into another branch hides its commits.

`crew/read-cloud-branch.ts` runs git for it, and brings a commit this clone lacks first (`core/bring-commit.ts`). A read that failed is
"not read", never silence.

## The worker row

`Worker` gains `cloud?: CloudRun`, saved as JSON like `launch` and `closing`. Its presence is the place. `host` stays `"claude"`.

| Field | Written by | For |
|---|---|---|
| `branch` | admission: `cloud/<spec>-<phase>-<first 8 of the worker id>` | which launch, and what sync reads |
| `base` | launch, when it cuts the branch | where the report begins |
| `session` | launch, or the report | Claude's own id, only for messages and the link |
| `carried` | carry | the newest commit on the phase branch, so a repeat skips it |
| `returned` | carry | what came back: `{ about, tip, message? }` each, so nothing is said twice for one tip and the second one is seen |
| `question` | carry | `{ sha, on: { board: askedAt } \| { crew: number }, answerNumber? }`: the commit it is about, how it is found again, and the message with its answer |
| `lastNumber` | message | numbers never start again and are never given back, also when Claude refused the send |
| `secondChanceAt` | carry | when it was written to once more after it said nothing. 30 quiet minutes later it is closed |
| `stayed` | carry | its newest commit when it left, when that is only on its own branch |
| `swept` | carry | its branch was looked at for the last time |
| `leaves` | stop, bring back, silence | `{ by, why: "stopped" \| "back" \| "silent", notes? }`: until when a last push counts, and what follows. `closing` on the same row is what was found at the end |

And one column for workers here, `moveToCloud?: { notes }`: a person asked to move this phase, so the next worker on it starts there. Only a launch here clears it. A newer cloud row that was really sent
uses it up.

**One id.** `Worker.session` is `cloud-<first 8 of the worker id>` from admission to the end. The claim is taken for it, the branch
ends in it, and people and `crew message` use it. `arrived` (`crew/rules/worker-life.ts:82`) writes the host's id to `cloud.session` and
leaves `session` alone. `hostId` (`crew/worker-ports.ts:108`) keeps it whole, or every cloud worker is called `cloud`.

`runtime/identity.ts` owns the prefix and one question, "can Claude's session list judge this id?". Every judge of a claim asks it:
`crew/claim-evidence.ts:15`, `claims/rules.ts:48`, `claims/live.ts:36`, `claims/snapshot-status.ts:16`, `sessions/dropped-changes.ts:26`.

**One lifecycle.** `Worker.state` and its table of allowed changes (`crew/rules/worker-life.ts:9`) hold for cloud workers unchanged.
`livenessOf` gets one more kind of facts, built from the row and the report:

A host only says "working" or that it can't tell. That a worker left, or hasn't arrived yet, `livenessOfWorker` adds from the row, so no host can end one.

| The row and the report say | Liveness |
|---|---|
| the row left (`withdrawn`, `ended`, `released`) | ended |
| parked, done, or a tip seen in the last 45 minutes | running |
| nothing new for 45 minutes, judged after a round that reached origin | unknown |

The first line does three things: a launch that stops after its claim gives the claim back, a late push never brings a worker back
(`crew/actions/close.ts:41`), and nothing writes to a session that is finished. `wokenUp` refuses a cloud worker that left.

**Counting.** The machine's slots (`freeSlots`, `slots.ts:98`) and a crew's worker limit (`fullCrew`, `crews.ts:171`) leave cloud
workers out; babysitters count as before. All ask `takesSlot` (`crews.ts`), also the crew board and the preview.
There is no limit on cloud workers. Every count that is shown or decides something says which one it is: slots on this computer, or workers in
the cloud. A phase that comes back from the cloud waits for one of the six slots like any other.

## Hosts

`hostKey(worker): "claude" | "codex" | "claude-cloud"`, and `WorkerHosts` is a record over those keys. A two-way comparison such as
`host === "claude" ? … : …` still compiles with a third key and makes it Codex. So every decision by host in `crew/` and
`commands/crew/` is a record over the keys, a host method or a switch the compiler checks, and `host-decisions.test.ts` refuses the
rest, also `hosts[worker.host]` and a `switch` with a `default`. `crew/move/` reads files from before the hub and is left out. `RuntimeId` stays `claude | codex`.

The cloud host is a full `WorkerHost` in two halves. `crew/worker-ports.ts` joins them for one row, because only the row says which branch to look at:

| Method | Answered by |
|---|---|
| `start`, `send` | `runtime/claude/cloud-host.ts`. Reads no Git, knows no crew |
| `find` | `crew/cloud-observer.ts`: the first push. `unknown`, and `absent` once a round that began 15 minutes after the send found none |
| `list` | the observer: the facts above |
| `findSend` | the observer: `Spec-Ack`. `unknown` for 45 minutes, then `absent`. A push without it says nothing: the worker reads messages between its turns |
| `stop` | does nothing: nobody can prove it, and a message would wake a finished session |
| `lastWords` | the observer: body of the last commit |

`start` runs `claude --permission-mode auto --cloud <brief>` in a terminal (`core/run-in-terminal.ts`, on `Bun.Terminal`), from the clone's main folder, where a person can name their environment (`remote.defaultEnvironmentId` in `.claude/settings.local.json`, which Git ignores), through a runner that is passed in and through the send gate like the other hosts.
It ends the program once the whole id was printed. An answer that takes longer than a minute is uncertain.
A `Bun.spawn` of its own would go around the fakes, and a test could start a paid session. `send` is
`claude -p "<text>" --cloud <id>`, which was tried without a JSON format. Both use the Claude folder the worker belongs to.

**Waking.** A push wakes nobody today: sync reads only branches that are checked out (`sync/keep-current.ts:111`), and a crew's wait
compares claims, board and reviews. A round now also asks for the live cloud branches, and `cloud_tips` keeps each tip and when it was
first seen (`sync/cloud-tips.ts`). Their commits are not fetched in the round: one that can't be had would keep every session's board old.

- **Time counts to the last round that read the branch** (`crew/rules/cloud-times.ts`), never to now. The tick looks after its workers before it syncs, so after a night asleep
  the clock alone would close a start that pushed hours ago.
- **The look keeps the commit that carrying went by** (`LastLook.tips`), and `watch-crew.ts` compares it with what a later round saw. The newest tip would hide a push that arrived
  between carrying and the board, and a first push whose start was only found in that tick.

## Launch

`crew launch execute <spec> <phase> --cloud`. Refused before anything is taken: a babysitter, a phase with `code: false`, no `cloud.ready` in settings (a file the project names; `playbook/settings.ts` knows the key), unsaved edits in the
phase's folder.

There is one launch action. `crew/actions/launch-cloud.ts` holds the order of the cloud's steps as its `place` and `request`, and
`commands/crew/crew-workers.ts` picks them by the row. Looking up a start and taking over from a process that died are the same for both places. `commands/crew/cloud-objection.ts` has every
refusal that is asked first, `launch-in-cloud.ts` what follows, `crew/claim-for-worker.ts` the claim.

| Step | If it stops here |
|---|---|
| stop older plugins, on the first cloud launch of a computer | nothing was taken |
| admit: row with `cloud`, no slot | withdrawn, as today |
| folder for the phase, then the second look at the board. It refuses any phase that is claimed (`start-check.ts:151`), so it comes before our own claim | withdrawn |
| claim for the worker's id, through the claim store, not `claim take`, which binds it to the caller | withdrawn, so the settle step gives the claim back |
| the phase branch goes to origin as the folder has it, because its work comes home there | the same |
| brief, then the worker's branch, made at that commit | the same; the sweep removes the branch |
| start | uncertain, and found by its first push |

A start that never came is closed after 15 minutes, and the crew goes on with the phase here (`ledger/decision-a-start-that-never-came-goes-on-here.md`). If the first one runs after all, nobody reads its
branch, so it costs tokens and never work.

## Carry: bringing work home

`crew/rules/cloud-step.ts` (pure) names the next step from row, report and time. The actions do one step at a time through `runAction`
over the worker's row, under one hub lease per worker that is free at once when its process is gone. So two ticks at once carry a worker once.
They run before `lookAfterAll` and the settle step, and only for the crew that owns the worker, because they send work. A worker whose crew has no
overseer waits for the takeover; only its closing doesn't. Without a cloud worker nothing is built and nobody is asked.

First match wins:

| Row and report | Step |
|---|---|
| it left, and its branch wasn't looked at since | sweep, in the same tick: delete the branch with a lease on `carried`, else on `base`. Gone already or moved on: leave it |
| a tip that isn't `carried`, or an open task of this phase that the report names, and the tip didn't come back as "moved" or for a key | land |
| a "done" that holds, and nothing but a note or an earlier "done" came back for this tip | deliver |
| `leaves` is over | hand over |
| `leaves` is set | nothing, nobody writes to it |
| its last chance passed without a push | hand over, as "silent" |
| an answer that it did not confirm, and none is on its way | answer |
| parked at a commit that is not asked yet, or that the board did not keep | ask |
| problems, or a "done" that doesn't hold, not said yet for this tip | turn back |
| quiet | nudge |

**Everything is written as the worker, from its folder.** The board's changes, the push gate and `settle-ended.ts` go by the session. Ticks of the
overseer would let the claim go before they are on origin, and the phase would start again. Only `commands/crew/in-its-name.ts` may name the
environment variable for that.

**Land** (`crew/actions/carry-cloud.ts`, its Git in `crew/land-cloud.ts`). Everything before the save of `carried` can be repeated.

1. Ancestry says what to do: origin's phase branch has the tip → landed; the tip has origin's → push, never forced (`pushBranch` with `commit`);
   neither → "moved"; can't tell → wait. The folder must have the row's branch open. Commits that only the folder has go to origin first.
   A sealed release and a PR in review or merged (`publish/branch-rules.ts`) are waits.
2. `fastForward` moves the folder. Edits in the way → the overseer hears it, origin goes on.
3. `phase tick` with `commit` for each open task the report names (`ledger/decision-land-the-tip-then-tick.md`). A moved task that can't be ticked is told and
   doesn't make it land again.

**Deliver** (`crew/actions/deliver-cloud.ts`, its checks and pushes in `crew/deliver-lane.ts`), one per tick:

1. Land once more: whoever died after publishing left a merge that only the folder has. Then the folder has to be at origin's phase branch. If not, wait.
2. An open approval is asked on the board, so nobody starts the phase only for its gate.
3. Errors of the spec (`doctor/check.ts` → `inSpecs`), then `plan/lane-delivery.ts`. With `shipsAlone`: push, publish the docs, push again.
4. What was saved leaves (`sendFirst`), and the board is read again. A tick that was not kept shows its task as open: wait, and it lands again.
5. `ended(worker, why, await measure(worker), now)`. The settle step gives the claim back.

**Hand over:** the last words become the phase's hand-off note, with the branch when its last tip didn't fit. Then 4 and 5 as above.

**Turn back** (`returned` on the row). The message names the commit, or a second one with the same words would count as heard with the first. Said already for this tip: nothing. The second time for the same reason at another tip: one question of the crew
(`crew/run-notes.ts` → `ask`; the board takes none about a phase whose tasks are all ticked). Else a message, saved together with what it is about
(`tell`). One that never arrived takes its entry with it.

| Came back | Counts |
|---|---|
| the phase branch or the shared branch moved: merge, run the gates, `done` again · notes nobody can read | no |
| a conflict · something that looks like a key in a commit · a doctor error · a "done" with tasks or results missing | yes |
| no answer, a hold, edits in the way | not told to the worker: the overseer hears it, and the next tick tries again |

No script runs a project's gates. A red gate shows as a "done" that doesn't hold.

**The worker does what needs judgement.** Before `done` it merges the spec's shared branch, runs the gates, and commits its lessons.

## Messages

`Worker.message` is the one slot, with `tell` and `settleMessage` as today, so a replaced overseer can't send. `crew/actions/talk-to-cloud.ts` has every word to a cloud worker.

- **Ask.** The row is saved first, with a time. Then the question goes on the board in the worker's name (`fromCloud` in `questions/plans.ts`), and it is found again by who asked and when: its id can still
  change before it is sent. The board didn't keep it: it is asked again. It approves a gate only when it names the gate's task. An open question of the same worker gets the new text. After the last
  task the board takes none, so the crew's own question does. Its answer (`crew answer`) goes out like any other.
- **Answer.** One that no commit confirmed goes out once more under its own number, in the words of the question's document. While it is out nobody else writes to the worker, `crew message` included.
- **Whose answer it is.** `answer.by` is a person's name or `the overseer of <name>` (`questions/who.ts`). An overseer's own answers no gate, and `answerText` and the next brief say so. `crew direct` marks each answer as the overseer's unless
  `--their-words` is there, so a forgotten flag never makes an approval.
- **A gap in the numbers** (a send that Claude refused, a message that got lost) is explained by the next message, so the worker doesn't park for it.
- **What a background tick finds for one time only** (a question of the crew, a self-approved gate) is saved at once in `run_notes.unsaid` and stays there until the overseer's own tick says it. An end in the cloud wakes the overseer too.
- **An answer that came after the carrying of a tick** makes the crew look again soon: that look has saved the board with the answer in it, so nothing else would.

## Silence, stop, bring back, move

| | Then | Who starts the phase again |
|---|---|---|
| **Silence** (never while it waits for us) | 45 minutes after the last push or message: one second chance. That is a nudge, the answer once more, or what came back said again. 30 minutes after it without a push: closed | the crew, on this computer |
| **Stop** (`crew give-up`) | `leaves` is saved, "stop now" goes out if it can, and five minutes later any tick hands over, whatever the session does | nobody. `closing.stoodDown`, as in `dead-workers-never-block` |
| **Bring back** (`crew launch` without `--cloud`) | as a stop. The notes go to the next worker | the crew, on this computer |
| **Move to the cloud** | `crew launch … --cloud` on a phase with a worker here saves `moveToCloud` and has it save, push and hand off | the tick that sees it end, in the cloud |

- Silence is judged by the last round that read the branch, and only when origin still has the same commit. While the weekly limit is known to be used up nobody is nudged or closed, and a nudge from before
  doesn't count.
- What can't land (a pull request in review, a folder in use) keeps a leaving worker for five more minutes. Then it is closed, and the phase's note names its branch.
- A question of the crew that nobody answered is closed with its worker. An answer that it did not confirm goes into the phase's note.
- A crew without an overseer has no tick. There a stop brings home what was pushed and closes at once.
- **Before its first push** the times are 15 and 15 minutes (`NOT_THERE_YET` in `cloud-times.ts`), with a text of its own (`BEGIN_NOW`). The commit its branch was cut from is no push, whenever it was first seen.
- **After a move nobody starts the phase here by itself.** What is refused before the start (unsaved edits, no setup) is tried again and told. A start that was sent and came to nothing holds the phase until a
  person decides, because each new one can cost a session.
- `movesToCloud` and `stoodDown` in `crew/closed-work.ts` are asked by the picker for every crew. `commands/crew/cloud-moves.ts` offers moved phases first, because they need no slot.
- **After sleep** the overseer's own tick begins with one summary (`commands/crew/away-summary.ts`) when it did not look for more than 45 minutes.

## Brief

`cloudBrief(tree, { state, phase, assignment })` in `crew/cloud-brief.ts` gives the whole first message, about 20 KB. It reads the phase's folder, starts
no Git and can refuse: a plan that is still in files, tasks or text that can't be read, a phase that is done. So ask it before anything is taken. The brief is, in this order:

1. `skills/spec/cloud-worker.md`, whole. The rules live only there, as a procedure of their own, because the machine may have no other plugin file.
   `execute.md` → *Cloud worker* is short: for whom it is, and which steps no longer hold.
2. The overseer's notes, then the launch's branch, the shared one and the phase's, each with its commands.
3. The phase with its task ids, earlier hand-off notes with their answers, the lessons that apply and the project's checks written out.
4. `principles.md`.

- **The clone is shallow** (50 commits), and a merge with an older fork point is refused. The brief starts with `git fetch --unshallow origin`.
- **Quiet work:** the rules ask for a push every 30 minutes, so 45 without one mean something.
- **Messages begin with `Message <n>`**, and each number is one more than the last. The worker notices a lost one by the gap.
- `tests/record-tick.git.test.ts` runs the example commits of the rules through Git and `readReport`.

## Which phases can't go

A phase file may say `cloud: false` (a deploy, a tunnel, a person's computer). It stays in the file when the plan is on the board (`PhaseState.cloud`). `crew/cloud-brief.ts` refuses it, so a named launch and a
move hear the reason before anything is taken, and a crew keeps it for a worker here.

## A crew fills the cloud by itself

`crew start --cloud-workers <n>` saves the number on the crew (`runs.cloud_workers`). Absent is zero, and then nothing of this section runs.

- **Where a phase goes** is one pure rule, asked while it is drawn from the queue (`crew/rules/cloud-places.ts`, `placedPicks` in `crew/pick.ts`). The cloud first, else here. Whoever finds no place stays in the queue.
- **What stays here** (`stayAfter`, `commands/crew/cloud-filling.ts`): `cloud: false`, a merge-back, a phase begun here, and one that was brought back, went quiet or never arrived there. A start that was refused before
  anything was sent goes here next, and there again only while no place here is free.
- **The number** counts all cloud workers of the crew and holds only for those it chose (`cloud.filled` on the row): in the transaction of the admission, before the claim, and in the transaction of the send.
- **Order:** moves, then the cloud, then here, because a start that waits for a slot ends the starts after it. At most as many at once as the crew has workers here, or three.
- **What holds the filling** is one answer, `roomInCloud(…).held`: the week's limit, or doubt about the machines there (`crew/rules/cloud-arrivals.ts`). The newest start that never arrived counts until one that was made after it
  arrives. For an hour nobody follows, then one at a time. Asked while choosing, right before the claim, by the preview and by the wait (`cloudHeld` in the last look). A dead start is no failed try of its phase (`closed-work.ts`).
- **Older plugins** are stopped in the claim step of the launch, not when the number is saved.
- The preview (`ready <spec> --order`) asks the same rule.

## Weekly limit

`runtime/claude/weekly-limit.ts` reads `cachedUsageUtilization.utilization.seven_day`, with its age, from the Claude folder the worker
starts in. Shown at each start. Missing, or older than a day without the end of its week: `unknown`, and nothing is refused. It is Claude Code's own cache and may
change shape: one reader, one test, never a crash. It lies in `~/.claude.json`, and in `$CLAUDE_CONFIG_DIR/.claude.json` when that is set. A value whose week is over is
unknown, however young it is.

From 90% a crew sends nothing there by itself. What a person names or moves still goes. The look remembers that (`cloudHeld`), and the wait ends when there is room again.

`commands/crew/known-limit.ts` renews a value that is unknown or older than an hour, before a crew with room chooses and before a launch by hand prints it: `claude -p "/usage"`, which writes the cache and takes 7 to 10 seconds. One process
at a time and once in ten minutes for each Claude folder, by a hub lease that nobody gives back. Within its week an old value still counts, because it only grows.

## Older plugins on the same computer

An older version would read a cloud row as a local worker that is gone, and free its phase. `WRITER` rises, but `min_writer` is raised
only by the first cloud launch on a computer. With the release it would stop older open sessions of people who never use the cloud. Two
places need care: `stopOlderPlugins` has one caller, the move out of old files, which keeps asking for 2 (`FIRST_WRITER`), and a new hub file starts with that number too.
The launch calls `stopPluginsWithoutCloud`. It leaves `min_writer_since` alone, because the move names workers by it. A hub made new after damage goes to 3 when a cloud row came along. A stopped session can't open the hub at all, reads included, until it restarts.

The new table raises `SCHEMA` to 15 `move_to_cloud` and `unsaid` to 16, and `runs.cloud_workers` to 17. Take the next number on `main` right before merging: two branches that both write 12 merge without a
conflict, and a hub at 12 never gets the second one.

## Tests

- **Rules:** `readReport` (order, merges with and without notes, a note outside the last paragraph, empty commits, done too early, open
  approvals, parked then answered); `cloud-step`; the liveness table; counting; who starts a phase again.
- **Simulator.** What decided whether a claim is released sat inside a function that needs the hub, Git and origin
  (`crew/settle-ended.ts:40`), and the simulator had a loop of its own that skipped unknown sessions (`tests/simulator/computer.ts:121`). Since
  phase 1 both ask `crew/rules/claim-holder.ts`, through the real `claimantOf`. In phase 4 cloud workers join, with pushes and a second computer.
  - It must hold: a running cloud worker has its claim. No claim outlives its worker. No commit of a closed launch reaches the phase
    branch. Every ticked commit is on it. A stopped phase starts only when asked. A closed session may still run beside its successor.
  - It must reach: a process that dies after the claim, a lost start, a push after closing, a death between tick and publish, an answer
    lost while parked, the computer asleep through `done`, a takeover in the middle of a delivery.
- **Hub:** a file from the last release gains the column, whatever its number.
- **Off means off** as in `design.md`.
- **One real-git test:** branch in with a merge of main, ticks and a moved phase branch out, run twice.
- Files that wait for their caller (phases 2 and 3) are listed in `knip.jsonc` until the phase that calls them.
