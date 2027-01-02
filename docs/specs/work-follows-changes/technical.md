# Technical

Paths are relative to `skills/spec/tools/`. Names of new things are final unless the code forbids one. What is remembered was decided on 2027-01-01: [facts, not conclusions](ledger/decision-what-the-check-remembers.md). Numbers are from 2026-12-31, one Mac, CRM board, unless they say otherwise.

## Words

"Settle" has three meanings in the code today (this job, `release_checks.settled`, claim attempts), and "check" has more. New code uses these words and no others.

| Word | Means |
|---|---|
| settle | The background job, as today |
| answer | What Git said to one question between fixed commits |
| kept | Saved in the hub, because it can't change |
| unknown | Git failed, ran out of time or lacks a commit. Or, where nobody may ask, nothing is kept |
| stamp | The fingerprint of everything the hub knows of a project that a settle reads |
| current | The project's row has today's stamp, and Git answered that settle |

## New modules

| File | Does | May not load |
|---|---|---|
| `sync/settle.ts` | The order of the steps: judge, write, note how it ended. Takes its ports from outside | `commands/`, `hooks/`, a host adapter |
| `sync/settle-ports.ts` | The only place that builds the real ports (`BoardSettlePorts`). The record's port comes from `gitPorts`, which reads the history with it | |
| `sync/judged-projects.ts` | The row per project, and whether anything moved | Git, a host adapter |
| `plan/git-answer-rules.ts` | Pure: which answer may be kept, and how long it holds | Files, Git, hub, clock |
| `plan/git-answer-store.ts` | The table `git_answers` | Git, a host adapter |
| `plan/git-answers.ts` | Looks in the store first, asks Git when allowed, keeps what may be kept | |
| `plan/merge-evidence.ts`, `plan/spec-evidence.ts` | Turn answers into what the rules of proof ask, for one caller and for many specs. `Kept<MergeEvidence>` starts no process | |
| `plan/write-specs.ts` | One write for many specs, without what the board wouldn't take | |

## What exists

- A round stores PRs (`pr/seen-pulls.ts`, `storePulls`), board documents (`record/confirmed.ts`, `storeStep`) and main (`sync/tips.ts`).
- `refresh` starts a settle when `prs_at` moved (`sync/keep-current.ts:148`). `prs_at` moves with every answer of GitHub, changed or not.
- A settle has two halves: `recordSeenPrs` (`plan/record-seen-prs.ts`) and `settleReleases` with `settleLive` (`sync/settle.ts`, `sync/settle-live.ts`). The first returns nothing after a failed write (`:32-35`). A settle with nothing to do also [goes to the board](ledger/gotcha-a-quiet-check-still-visits-the-board.md) for work that can't be proven.
- `gitMergeEvidence` (`plan/merge-proof.ts:116`) already keeps answers, for one process: a "yes" always, a "no" only to a full commit, never "unknown". This spec gives that memory a place in the hub.
- What counts as merged is in `plan/delivery-history.ts` and `plan/merge-proof.ts`. What counts as released is in `plan/live-rules.ts` and `plan/ops/live.ts`. **No verdict changes here.** One type does: `addsNoCode` gets a third answer, "unknown", and the rules go on treating only "yes" as yes.

## Git's answers

One new table, `git_answers`: `project`, `question`, `about`, `against` as the key, then `answer` and `main_tip`. `SCHEMA` goes up. `WRITER` stays, because older versions don't need it.

| Question | Asked by | Kept |
|---|---|---|
| Is commit A in commit B? | `inHead`, `staleForDoc` (`mergedSha` in `cutFrom`), the release half | "Yes" for good. "No" for good, but only from a clone that isn't shallow |
| Is commit A on main? | `onDefault`, the release half | With `main_tip`. When main moved and has all of the old main, "yes" moves on to the new tip, and "no" is asked again. When it was rewritten, both are |
| Which paths did merge A change? | `changedPaths` | For good |
| Which paths does A add that neither the PR nor main has? | `addsNoCode` | It reads main, so with `main_tip`. Without code among them they move on with main like a "yes". Which path is code is our rule, so it is applied when they are read. Only from a clone that isn't shallow. When A lacks the head, the first question has answered already and main isn't read |

- **Only full commit ids.** A name like `origin/main` is turned into its tip first.
- **"Unknown" is never kept.** A commit can still come, and a slow moment of the Mac isn't a fact.
- **A "no" and added paths from a shallow clone aren't kept.** All clones of a project share the hub, and only one of them may be cut. A fetch can cut or complete it while Git answers, so it has to be whole before and after.
- **Saved as soon as it is there**, a few at a time. A process that dies leaves its answers to the next one.
- It starts empty after damage (`comesBackFrom` is not the damaged file). Then everything is asked once.
- Two versions of the plugin share it: what Git says doesn't depend on our rules. If the meaning of a question changes, it gets another name.
- Answers about commits nobody mentions any more stay. They are small. Nothing cleans them up until that costs something.

**Two ways to read it.** *Asking* looks in the store and then asks Git: the settle while it judges, and commands. *Kept only* never asks, and what isn't there is "unknown": a retry of a write, and a board load. They are different types, so nobody can hand the asking one to a write of the settle.

A board load gets no Git at all (`plan/stored-answers.ts`, `board/seen-merges.ts`, phase 5). For owed merges it takes an open question for a "yes", so what may still be proven is owed. Open means: nothing is kept, the row isn't current and doesn't list the question. Added code that was found for an older main counts as known. [Why](ledger/gotcha-the-advice-to-clear-a-wait-is-the-fallback.md)

Commands use the same table since phase 5 (`plan/answers-here.ts`). An answer that reads main is saved only when it is about the main that the hub has.

**"Unknown" comes through** since phase 6, also from a Git that was killed (`core/run.ts`). Each reader of the answers is made for one spec and hears why something stayed unknown: a commit is missing, Git failed, or nobody asked (`plan/spec-evidence.ts`). Where a rule needs yes or no, as `staleForDoc` does, it goes on getting "no". A newer PR then doesn't replace a merged one on its document until Git has answered, and until the merge has its credit (`plan/record-seen-prs.ts`).

Measured on 2026-12-31, CRM board, read-only, PR half: 158 specs need 16 different answers. 7 never change, 3 end before main is read, 6 depend on main. The release half has 31 merges with two answers each, all for good once they are on main.

## Has anything moved?

A second table, `judged_projects`: `project` and `rules` as the key, then `started_for`, `stamp`, `again_at` and `unanswerable`. `started_for` is a read of the PRs (`prs_at`). `again_at` is a time of the real clock, and without one the next read starts a settle. `unanswerable` (phase 5) is the list of questions that this clone could not answer, because a commit is missing or the clone is cut off. It is empty when all were answered, and missing when Git failed. It took the place of the planned `unsure`. `stuck` (phase 7) are the specs that could not be checked, and `failure` the raw text of a settle that failed. Each ending of a settle says how long to wait (`SettleEnding.again`), and it has to, counted from its beginning. 0 is at once. `rules` is `SETTLE_RULES`, the number of the rules of proof and release. A version with other rules has a row of its own and judges once.

The stamp is made of `record_tip`, main's name and `main_tip`, each PR without CI, reviews and labels, and the specs that claims or unsent changes block. `docs_tip` isn't in it: it only follows `main_tip`, and a settle moves it itself. It opens no document. Measured: 0.6 ms with 326 PRs.

**A settle is due** when `again_at` has come, also without a new read of the PRs. And with a new read, when there is no row, no `again_at`, or the stamp differs. Nothing else starts one. Whoever starts one clears `again_at`, so eight sessions start one, and the next read replaces a process that dies.

- `prs_at` is not in the stamp. An answer of GitHub that only changes CI starts nothing.
- Hash what the judge gets, whole, with `core/digest.ts`, and not a list of fields beside it. Draft state and end time decide too (`plan/pr-sync.ts:44-52,78`).
- Main moves about 93 times a day. Each starts one process, which asks Git again only the questions that read main.
- The stamp saved is the one from before judging, never one taken afterwards. Its own write then starts one more settle, which asks nothing and writes nothing.
- The allowed statuses come from a file in the folder of whoever runs the job (`core/taxonomy.ts`) and aren't in the stamp. A change there shows after a day at most.

Built in phases 3, 4 and 7:

| The settle ended | Examples | `again_at` |
|---|---|---|
| finished | | After a day |
| not here | The board is off, docs aren't on main (both are defaults), a source checkout | After a day |
| waits for a person | `awaiting manual release`, `awaiting gate` | After a day |
| waits for time | A release that runs, one that failed, or one GitHub said nothing about | Its own time, see below. At once when one pass didn't get to all |
| a commit is missing, or a cut clone said no | Origin was asked for it and this clone still lacks it. A fetch that failed counts as failed | After an hour |
| passed a spec over | It was claimed or had unsent changes while the settle wrote, and not when the stamp was taken | The next read |
| time was up | A large backlog | At once, when it kept an answer or put a spec off. Otherwise the next one would end at the same question, so after 5 minutes |
| a spec is stuck | The board refused it, or Git gave no answer about it | That spec has its own time: as long as it has lasted, at least 5 minutes and at most an hour. The others don't wait for it |
| failed as a whole | Origin is silent, a question came up inside a write | After 5 minutes |

The stamp is saved each time. The earliest time wins. A process that died saved nothing.

Today one text stands for all of these (`sync/settle-live.ts:56-84`), and the PR half says nothing after a failed write. Read as failures, ordinary waits would start a process every round again. Read as success, a failure would be forgotten. 

What is accepted:

- "Missing" is true of one clone, and the row is per project. So a clone that lacks a commit can keep a whole one beside it waiting for an hour.
- Somebody who changes a rule of proof and forgets `SETTLE_RULES` sees it on a quiet board after a day.
- When main moves, each kept answer that reads main is saved again, one by one. With 1,000 of them that took 0.35 s. The CRM has about 6.

### What the full check repairs today

It still judges everything, so nothing can be left out by a wrong choice of specs. What is left is when it starts.

| Leftover | Started by |
|---|---|
| A settle that crashed | No new row |
| A write that failed | `again_at` |
| An older plugin recorded a merge without proof, a late tick, a new wait in another spec | `record_tip` |
| A commit that arrives later | `again_at`, because it was unknown |
| A spec that was claimed or had unsent changes | Claims, unsent changes |
| A release that settles with time | `again_at` |
| A changed release policy on main | `main_tip` |

A spec that only exists in files can wait for one on the board. The settle doesn't see that wait today (`joinedSpecs` in `plan/record-seen-prs.ts`), and a board load does. That stays as it is.

## When time alone changes something

| Case | Look again |
|---|---|
| Release running or failed, or GitHub said nothing | 30 seconds later in the first hour after the merge. Every 5 minutes on the first day. Then every hour, also when nobody knows when it merged |
| Merge without workflow runs | The same. So it is live within 30 seconds of the ten minutes that the rule says |
| Waits for a gate or a manual release | Not by time. The board changes when somebody passes it |

Built in phase 4. The pauses are in `nextLook` (`plan/live-rules.ts`), worked out per merge commit from `merged` and `checked` in `release_checks`. Nothing counts tries, and a stuck release never slows down a fresh one. `observeReleases` asks only those whose time has come, ten in one pass, and says when it has to come back. The pauses are the agent's choice, except for the ten minutes.

- `checked` is when GitHub was asked about the release. 0 means never, because a person had to release it. So a policy that changes is followed at once.
- Sessions that wait refresh every 5 seconds, so a time is noticed about that late.
- A time that can't be right (`checked` in the future, `again_at` more than a day ahead) counts as come. Somebody set the clock back.
- 2.141 gives up a pass when a `checked` is newer than its read of the PRs, and its next read goes on.

Nothing runs while no session, page or crew is there. That is the case today too.

## Who starts it

Built in phase 2. One transaction finds that something moved or a time has come, that nobody settles, and that nobody started a settle for this read of the PRs, and then notes the read in `started_for` (`mayStartSettle`, `sync/judged-projects.ts`).

- **Nothing is handed over.** The process takes the lease itself, as before. So a start that fails, a process that never comes up or a starter that dies holds nothing, and the next read starts the next one.
- Without `started_for` each of 8 readers in turn would start one again after a settle that died, or whose own write moved the board. Two processes of two reads meet at the lease.
- The lease keeps its name `settle <project>` and its 30 minutes. 2.140.1 and later then stay out while it is held. One name has one length (`gotcha-one-lease-name-has-one-length`).
- 2.140.0 and older know no lease. They go on until those sessions restart.
- Who may not write (`writes: false`) starts nothing, as today.

## Judge, write, note

1. **Judge** the whole board once, in memory, with the functions of today and answers that are kept or asked. 75 ms without Git (wave 3).
2. **Write** what is owed, all together, with `snapshot: true`. Each plan ran once before on the board that was judged, and asked what it needs. At a new tip it runs again with kept answers only. What the board wouldn't take of one spec is left out inside the plan (`plan/write-specs.ts`), so the others land in the same write.
3. **Note** how it ended in the row of the project.

Order inside a spec stays: prove a merge before a newer PR replaces its document (`ship-completed-phases`, `principle-ask-the-phase-not-the-group`).

A task that appears between 1 and 2 can raise a question nobody asked. It is "unknown" in the retry. Then nothing is proven by it, and the settle ends as failed.

There was a second way to prove older merges (`sync/older-merges.ts`), gone since phase 3. One case differed: a final PR has the number of its lanes, and a newer PR from the same branch hid it from `owedMerges`. That is repaired in `withReplacedMerges` (`plan/seen-prs.ts`).

Each write to the board costs a fetch and a push. Count calls to the remote apart from local Git.

## Limits

- A settle asks Git for at most **60 seconds**. Then it goes on with kept answers only, writes what is proven and ends as "time was up".
- A local Git call inside it gets **20 seconds** (`timeoutMs`, `core/run.ts:17`). Calls to the remote keep their limits.
- It runs at low priority, and its Git with it.

Built in phase 7. The runner of `look-main.ts --settle` has the 20 seconds and the priority, and `settle.ts` the minute. A spec whose Git hangs isn't asked about again in that settle, and not before its next try. So three that hang cost one settle its minute and nobody else anything.

What had to wait is *withheld*, and that is neither "no" nor a failure: the merge is left out of the look at releases, or its phase would read "changed paths unavailable". A later run that Git can't place leaves the reason of a release as it was.

These are limits of this one job. On 2026-12-29 Anton cut "a machine limit for background Git". This is not that, and must not grow into it. The numbers are the agent's choice.

What a person should hear stands in `judged_projects.stuck`, as JSON: spec, reason, raw text, since when, the next try, and which reasons were told (`sync/stuck-specs-rules.ts`). An entry goes when the spec could be judged again. It is merged when the settle ends, because somebody can hear of it meanwhile. `synced.release_problem` is no place for it: it also holds ordinary waits such as "release pending" (`tests/live-policy.test.ts:40`). Nothing writes it since phase 7. The column stays for older ones.

## Other writes that ask inside the retry

| Write | Asks inside today | Can be gathered before | Must stay at the tip |
|---|---|---|---|
| `plan/board-upkeep.ts:47` | Main, all worktrees, origin's branches, claims | All of it | The choice against the view, `authorized()`, and that main is still the one that was read |
| `plan/published-coverage.ts:26` | Main and its documents | Both | The card's number and what is covered |
| `sync/publish-live.ts:29` | `ls-remote` | That main is still published, once before the first try | Claims, unsent changes, versions, and that main in the hub is still the one that was judged |

**"Main is still the one that was read"** needs the network today, inside each try. New, for both writers and for `--finish` (`sync/look-main.ts:46`): ask origin once right before the first try, and in each try compare with main's tip in the hub. What this computer hasn't heard yet can slip through in the seconds of the retries. That is accepted.

Built in phase 6a as `watchMain` (`mainline/main-moved.ts`), for `--finish` too. The hub is usually behind what was just read from origin, and a late round can store an older main. So main moved when the hub's tip is neither what it was right before the read nor what was read. The same gap holds for a main that this computer landed itself: the hub hears of it with the next round.

On a move upkeep writes nothing and gives its turn back. The card of a published spec starts over with the new main, because nobody would ask for it again.

Upkeep's file publication (`fileEdits`) reads folders and branches again when main moves. That loop stays. It only repeats when what it reads has changed.

Foreground commands that ask inside the retry stay as they are. A person waits for one of them at a time. [The list of 2026-12-31, not complete](research/2026-12-31-wave-1-where-the-work-repeats.md).

`boardUpkeep` was the only one that needed an async plan. It gathers first since phase 6a, and `RecordPlan` takes no promise. That stops plans that wait for a promise. It doesn't stop Git: `git.run` is synchronous. Since phase 8 two things do. A plan whose evidence asks is an `AskingPlan` (`record/write.ts`), and no write takes it. `lint/retried-plans.ts` refuses a Git inside a plan. `forSomebodyWaiting` is the way around for a foreground command, and `lint/retried-plans.json` lists who uses it. Neither sees what comes in as a function from elsewhere, as `prepare` does in `plan/revision/save.ts`.

The writers that ask in the foreground: `plan/pr-sync-send.ts` (twice), `commands/crew/continue.ts` (twice) and `plan/revision/save.ts`.

## Tests

- **Is it right?** On random boards a settle with kept answers leaves the same board as one that asks Git everything. On random histories, also shallow ones and with a main that moves, a kept answer is always what Git says.
- **Is it cheap?** Count Git processes, never time (`_playbook/gates.md`). A count of 0 proves nothing when the check never ran. Each of these tests first sees it do work.
- Both live in `tests/simulator/`, which every `verify` runs. The folder has 3 seconds.
- A new fixture, `tests/many-merges.ts`, beside `tests/many-folders.ts`. [What exists and what gives wrong answers](research/2026-12-31-craft-names-tests-and-what-goes.md).
- A new table also needs its row in `tests/runtime-boundaries.test.ts` and in the state table of `AGENTS.md`.

## What would change the plan

- Judging the whole board takes more than about half a second without Git. It grows with the board, and today it is 75 ms for 156 specs. Then judge only the specs whose documents changed. The stored answers stay as they are.
- Many answers that read main. Today 6. Each is asked again with every move of main.
