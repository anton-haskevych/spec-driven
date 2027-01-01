# Technical

Paths are relative to `skills/spec/tools/`. Names of new things are final unless the code forbids one. Numbers are from 2026-12-31, one Mac, CRM board, unless they say otherwise.

## Words

"Settle" has three meanings in the code today (this job, `release_checks.settled`, claim attempts), and "check" has more. New code uses these words and no others.

| Word | Means |
|---|---|
| settle | The background job, as today |
| stamp | The fingerprint of the facts of one spec |
| judge | Work out from facts and answers what shipped |
| judged | The stamp and time of the last judgment |
| due | Has to be judged again |
| unproven | A merged PR whose proof was asked for and is missing, with every answer known |
| unsure | An answer was "unknown": failed, timed out, or a commit isn't here |

## New modules

| File | Does | May not load |
|---|---|---|
| `sync/settle.ts` | The job: due specs, gather and judge, write, remember. Takes its ports from outside | `commands/`, `hooks/`, a host adapter |
| `sync/due-rules.ts` | Pure: stamp, due, the next time | Files, Git, hub, clock |
| `sync/judged-specs.ts` | The store | Git, a host adapter |
| `sync/settle-ports.ts` | The only place that builds the real ports. Today `gitPorts` and `settlePublished` both do | |
| `plan/recorded-evidence.ts` | Keeps every answer, and answers a retry from them | Git |

## What exists

- A round stores PRs (`pr/seen-pulls.ts`, `storePulls`), board documents (`record/confirmed.ts`, `storeStep`) and main (`sync/tips.ts`).
- `refresh` starts a settle when `prs_at` moved (`sync/keep-current.ts:155`). `prs_at` moves with every answer of GitHub, changed or not.
- A settle has two halves: `recordSeenPrs` (`plan/record-seen-prs.ts`) and `settlePublished` with `settleLive` (`sync/live-policy.ts`, `sync/settle-live.ts`). The first makes its own board port and returns nothing after a failed write (`:36-39`).
- What counts as merged is in `plan/delivery-history.ts` and `plan/merge-proof.ts`. What counts as released is in `plan/live-rules.ts` and `plan/ops/live.ts`. **No verdict changes here.** One type does: `addsNoCode` gets a third answer, "unknown", and the rules go on treating only "yes" as yes.

## The table

> **Open.** What is remembered, conclusions per spec or facts from Git, is a question to Anton ([decision](ledger/decision-what-the-check-remembers.md)). This section, the stamp of a spec and phases 6, 3, 3a, 3b, 4 and 5 hold for conclusions. Phases 1, 2 and 6a hold for both.

One new table, `judged_specs`, beside `judged_projects` ([has anything moved](#has-anything-moved)). `SCHEMA` goes up. `WRITER` stays, because older versions don't need it.

| Column | Holds |
|---|---|
| `project`, `rules`, `spec` | Key. `rules` is `SETTLE_RULES`, the number of the rules |
| `stamp` | What was judged |
| `judged_at` | When |
| `again_at` | When it has to be judged again though nothing changed. Always set |
| `main_tip` | Main's tip, if an answer about main was anything but "yes". Else empty |
| `unproven` | Numbers of the merged PRs that are unproven, as JSON |
| `unsure_since` | Since when an answer was unknown, or the job failed here. Else empty |
| `problem` | The code of the reason a person should hear. Else empty |
| `told_at` | When somebody heard it, as in `kept_folders` |

**Due** is a spec without a row, with another stamp, with an `again_at` that has come, or with a `main_tip` that isn't main's tip any more. Nothing else decides it.

- It starts empty after damage (`comesBackFrom` is not the damaged file).
- **Two versions.** Each reads and writes only rows with its own number. Whoever comes second finds the work done and writes nothing to the board. Rows of another number are removed when nobody judged with it for a week.
- **When a row is written.** After the spec's writes landed or proved unnecessary, or after the job failed on it, then with `problem` and a near `again_at`. A process that died wrote no row.
- **The stamp saved is the one that was judged**, taken before judging, never one taken afterwards. Its own write then makes the spec due once more. That second look writes nothing. A stamp taken afterwards could hide what somebody else changed meanwhile.
- Times of releases stay per merge commit in `release_checks` (`merged`, `checked`, `settled`). A spec can have one that runs, one that failed and one that waits for a person. Its `again_at` is the earliest time of them all.

## Has anything moved?

A table of its own, `judged_projects`: `project` and `rules` as the key, `stamp`, `judged_at`, `again_at`. The stamp is made of `record_tip`, `main_tip`, `docs_tip`, the observed fields of all PRs, the claims and the unsent changes. It opens no document. Measured: 0.6 ms with 326 PRs. Its `again_at` is the earliest time at which something has to be looked at again.

- `prs_at` is not in it. An answer of GitHub that only changes CI starts nothing.
- Main moves about 93 times a day. Each starts one process. It asks Git only where an answer depended on main.
- It is saved as it was when the job began, and depends on how the job ended:

| The settle ended | Examples | Stamp | `again_at` |
|---|---|---|---|
| finished | | saved | 5 minutes until the next releases know what they missed, later a day |
| not here | The board is off, docs aren't on main (both are defaults), a source checkout | saved | a day |
| waits for a person | `awaiting manual release`, `awaiting gate` | saved | as finished |
| waits for time | A release that runs, in its first hour | saved | with the next read of the PRs |
| failed | A refused write, GitHub or Git gave no answer | not saved | after 5 minutes |

Today one text stands for all of these (`sync/settle-live.ts:56-84`), and the PR half says nothing after a failed write. Read as failures, ordinary waits would start a process every round again. Read as success, a failure would be forgotten.
- The stamps of the specs need the whole board (about 50 ms). Only the started process works them out, never a reader and never inside a transaction.

## What is in a stamp

Everything comes from the hub, in memory, without Git.

| Part | From | Why |
|---|---|---|
| Path and version of each document of the spec | `documents` | Tasks, PR documents, merges, gates, layout |
| Each PR it owns, as `prObservedOfRow` gives it | `pulls`, matched as `ownsPr` does | Hash what the judge gets, whole, and not a list of fields beside it. Draft, merge day and end time decide too (`plan/pr-sync.ts:44-52,78`). CI, review and labels aren't in it |
| The exact merge time of those PRs | `mergeTimes` | Tells a late tick from a shipped one |
| Which of its phases another spec waits for | `mergeWaits` over all specs | A new waiter makes an old merge matter |
| Which of its checks another phase requires | `requiredChecks`, with the specs in main's files | Decides whether it can be done |
| Whether a claim or an unsent change blocks it | `claims_now`, `unsent` | Publishing skips it meanwhile |
| Main's release policy | `main_documents` | Gates and manual paths |

Not in it:
- **Main's tip.** See `main_tip` above. `addsNoCode` leaves out what main has (`plan/merge-proof.ts:149`), so its "no" depends on main as well.
- **The number of the rules.** It is in the key.
- **The allowed statuses.** They come from a file in the folder of whoever runs the job (`core/taxonomy.ts`), and the row belongs to all clones. Two clones with different files would undo each other's answers. A change there shows after a day at most.

### What the full check repairs today

Each has one of the three ways to become due, and one test.

| Leftover | Becomes due by |
|---|---|
| A settle that crashed | No row |
| A write that failed | `again_at` |
| An older plugin recorded a merge without proof | Documents |
| A commit that arrives later | `again_at`, and `main_tip` for one that came with main |
| A late tick | Documents |
| A new wait in another spec | Waiters |
| A spec that was claimed or had unsent changes | Blocked |
| A release that settles with time | `again_at` |
| A changed release policy on main | Policy |

A spec that only exists in files can wait for one on the board. The settle doesn't see that wait today (`plan/record-seen-prs.ts:43-44`), and a board load does. That stays as it is. What an overseer reads about it must not change either, see phase 5.

## When an answer runs out

| Case | Look again |
|---|---|
| Release running or failed | 30 seconds later (`PULLS_EVERY_MS`) in the first hour after the merge. Every 5 minutes on the first day. Then every hour |
| Merge without workflow runs | Ten minutes after the merge, as the rule says |
| Waits for a gate or a manual release | Not by time. The board changes when somebody passes it |
| Unsure, or the job failed on it | After the time since `unsure_since`, at least 5 minutes, at most an hour |
| Everything else | After a day |

The pauses come from times that are stored anyway, so nothing counts tries. They are the agent's choice. Only the ten minutes exist today. The clock is the real one. Today `prs_at` serves as the clock, and `observeReleases` refuses a second pass for the same one (`sync/release-observe.ts:57`). That goes.

Nothing runs while no session, page or crew is there. That is the case today too.

## Who starts it

`takeSendingWhenLeft` (`record/sending-turn.ts:45`) is the model: one transaction finds that work is left and takes the turn.

- **Sign with a process number from the start.** The sender signs "starting" for 20 seconds, and `processGone` can't tell that such a holder died (`core/pid-file.ts:32`). Here the turn lasts 30 minutes, so a child that never comes up would block the job that long. Take it with the starter's number, start the child, and `handOn` to the child's number at once.
- **The child doesn't take the turn. It gets it.** The starter passes the lease along, as `sync/start-sender.ts` does. The child confirms it with its epoch before any work, as `keepsSending` does, and stops when somebody else has it. Today `settle()` takes the lease itself. It would find it held and leave, each time.
- The starter gives the turn back when the start throws or starts nothing. `startLook` has to return the process number for this. Today it returns only the end.
- The lease keeps its name `settle <project>` and its 30 minutes. 2.140.1 and later then stay out while it is held. One name has one length (`gotcha-one-lease-name-has-one-length`).
- 2.140.0 and older know no lease. They go on until those sessions restart.
- Who may not write (`writes: false`) starts nothing, as today.

## Judge, write, remember

Ten due specs at a time. The clock is looked at between specs.

1. **Judge** once against the hub's board with the functions of today. Every question goes through `plan/recorded-evidence.ts`, which asks Git or GitHub and keeps question and answer. So nobody has to know beforehand what will be asked.
2. **Write** all of them together, with `snapshot: true`. At a new tip the plan judges again, and its only evidence is what was kept. A refused batch is written again spec by spec.
3. **Remember** a row for each.

Order inside a spec stays: prove a merge before a newer PR replaces its document (`ship-completed-phases`, `principle-ask-the-phase-not-the-group`).

**A question nobody asked before is "unknown"** in step 2. A task that appeared meanwhile can raise one. Then nothing is proven by it, and the spec is unsure.

**"Unknown" never becomes "no".** Today it does in three places that the settle uses: `sync/live-policy.ts:40` and `plan/git-ancestry.ts:5` read every exit code but 0 as "no", and `addsNoCode` answers `false` when Git fails (`plan/merge-proof.ts:149-151`). A time limit gives exit code 124. `contains` (`core/contains-commit.ts`) has it right. Where a rule needs yes or no, as `staleForDoc` does, it goes on getting "no", and the recorder notes that it was unknown. In a shallow clone "no" counts as "unknown", because the hub is shared by all clones of a project and only one of them may be cut.

Each write to the board costs a fetch and a push. That is why ten go together. Count calls to the remote apart from local Git.

## Limits

- A check works for at most **60 seconds**, looks at the clock between specs and leaves the rest due.
- A local Git call inside it gets **20 seconds** (`timeoutMs`, `core/run.ts:17`). Calls to the remote keep their limits.
- It runs at low priority, and its Git with it.

These are limits of this one job. On 2026-12-29 Anton cut "a machine limit for background Git". This is not that, and must not grow into it. The numbers, also the ten, are the agent's choice.

The problem a person should hear stands in `judged_specs.problem` and nowhere else. `synced.release_problem` is no place for it: it also holds ordinary waits such as "release pending" (`tests/live-policy.test.ts:40`). This version stops writing it. The column stays for older ones.

## Other writes that ask inside the retry

| Write | Asks inside today | Can be gathered before | Must stay at the tip |
|---|---|---|---|
| `plan/board-upkeep.ts:47` | Main, all worktrees, origin's branches, claims | All of it | The choice against the view, `authorized()`, and that main is still the one that was read |
| `plan/published-coverage.ts:26` | Main and its documents | Both | The card's number and what is covered |
| `sync/publish-live.ts:29` | `ls-remote` | That main is still published, once before the first try | Claims, unsent changes, versions, and that main in the hub is still the one that was judged |

**"Main is still the one that was read"** needs the network today, inside each try. New, for both writers and for `--finish` (`sync/look-main.ts:46`): ask origin once right before the first try, and in each try compare with main's tip in the hub. What this computer hasn't heard yet can slip through in the seconds of the retries. That is accepted.

Upkeep's file publication (`fileEdits`) reads folders and branches again when main moves. That loop stays. It only repeats when what it reads has changed.

Foreground commands that ask inside the retry stay as they are. A person waits for one of them at a time. [Full list](research/2026-12-31-wave-1-where-the-work-repeats.md).

`boardUpkeep` is the only one that needs an async plan. Once it gathers first, `PreparedPlan` (`record/write.ts:35`) can go. That stops plans that wait for a promise. It doesn't stop Git: `git.run` is synchronous, and `coverPublishedSpec` calls it from a synchronous plan today. Phase 8 has the rule for that.

## Tests

- **Is it right?** Random boards, one random fact changed at a time: a merge, a tick, a claim, a waiter, a failed release, a crash, main moves. After the due specs were judged, the board is the same as after a check of everything. A difference is an input the stamp lacks. Cases we thought of can't find the one we forgot.
- **Is it cheap?** Count Git processes, never time (`_playbook/gates.md`). A count of 0 proves nothing when the check never ran. Each of these tests first sees it do work.
- Both live in `tests/simulator/`, which every `verify` runs. The folder has 3 seconds.
- A new fixture, `tests/many-merges.ts`, beside `tests/many-folders.ts`. [What exists and what gives wrong answers](research/2026-12-31-craft-names-tests-and-what-goes.md).
- A new table also needs its row in `tests/runtime-boundaries.test.ts` and in the state table of `AGENTS.md`.

## What would change the plan

- A stamp that differs for many specs all the time. Then a part of it is too wide. Measured on 120 board writes: 1.06 specs on average, 31 at most.
- More than about 20 Git processes for one due spec. Then reading the history once (1 to 4 s, 80,000 commits) is worth it.
