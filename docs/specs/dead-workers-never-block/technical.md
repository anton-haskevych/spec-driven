# Dead workers never block — Technical

Paths start at `skills/spec/tools/`. Ground truth: [stuck records](research/2026-12-21-wave-1-stuck-records.md), [proof and consumers](research/2026-12-21-wave-2-proof-and-consumers.md), [craft](research/2026-12-21-craft-one-answer.md), [architecture council](research/2026-12-21-architecture-council.md). Line numbers are from `1ba15364`. Recheck them before editing.

## 1. Contracts

| Printed word | Type | File |
|---|---|---|
| running, not running | `Liveness` | `runtime/liveness.ts` |
| on origin, tasks done | `LandedWork` | `crew/landed-work.ts` |
| closed launch (the refusal) | `LaunchReleased` | `crew/launch-released.ts` |
| Not launched, Waiting | `Hold` | `crew/holds.ts` |
| Waiting for merge-back | `unlandedPhases` | `crew/landed-work.ts` |
| Lock held, Lock cleared | `LockState` | `workspaces/abandoned-lock.ts` |

### Process probe · `core/pid-file.ts`

```ts
type ProcessState = "alive" | "gone" | "unknown";
function probeProcess(pid: number, probe?: Probe): ProcessState;   // gone only on ESRCH
```

`isAlive` stays for its current callers until each is reviewed. It reads any error except EPERM as dead. These sites repeat the same check and move onto the probe, keeping their own guards: `claims/crew-lock.ts:20`, `crew/coordinator-process.ts:80`, `page/process.ts:104`, `workspaces/publication-token.ts:15`, `workspaces/interrupted-launch.ts:55`, `sessions/proc-starts.ts:71`, `trees/prune-background.ts:80`. A site that must differ gets a line in the ledger.

`sessions/proc-starts.ts` keeps `verifySessionProcesses` and gains a form that returns each session with its verdict (`live`, `gone`, `reused`) instead of dropping dead ones (`:61`). Start times are compared in UTC. A failed `ps` fails the read, as today.

### Liveness · `runtime/liveness.ts`

Pure. Imports types only. Shape follows `close/verdict.ts:47-86`.

```ts
type EndProof = "job-settled" | "handed-off" | "process-gone" | "pid-reused" | "turn-finished" | "not-running";
type Liveness =
  | { kind: "running" }
  | { kind: "ended"; proof: EndProof }
  | { kind: "unknown"; reason: string };

type Unread = { unread: string };                    // a failed read is never the same as finding nothing
type WorkerFacts =
  | { runtime: "not-started" }                      // reserved, no worker id saved yet
  | { runtime: "claude"; job: "settled" | "asking" | "open" | "none" | Unread;
      process: "live" | "idle" | "gone" | "reused" | "none" | Unread; justSent: boolean; inFlight?: boolean; claim?: "held" | "released" | "none" }
  | { runtime: "codex"; turn: "running" | Unread } | { runtime: "codex"; turn: "finished"; shutdown: "verified" | Unread }
  | { runtime: "other-machine" };

function livenessOf(facts: WorkerFacts): Liveness;
```

Rules, in order:

1. Another machine is unknown. A launch with no saved worker id is unknown (`not started yet`). Only the existing unsent proof frees it.
2. A live process that is busy, or a running Codex turn, is running, even beside a settled job: that job was resumed. Claude keeps the process of a job idle for an hour after its last turn. An idle one is ended when its job is settled and the worker holds no claim (`job-settled`), or when the worker took its claim and released it with nothing in flight (`handed-off`), whether its job is blocked on text or still says working. A job that says working and changed under two minutes ago may have woken up, so it counts as running, and so does a job that cannot be read. Anything still running or queued (`inFlight`) keeps either one running. An open artifact watch does not count. Otherwise it is running. A parked session (`parkedJobId`) is not a live process.
3. Claude: without a trusted process list nobody but a live worker is judged, not even a settled job, because it may have been resumed. Otherwise a settled job is ended (`job-settled`). A saved process that is gone or reused is ended, even when the job file still says working or blocked.
4. Claude: no process record, with the job and session lists both read in full, is ended (`not-running`), whether the job is missing or still says working or blocked. Measured on December 21: 5 of 5 blocked jobs had no process record and the running background job had one. `justSent` makes it unknown, because the job file can appear before the process record. It means under two minutes since the run row's `at`, which is written after the send, or a worker id with no row yet. `dispatchedAt` is set before placement and is too early. An open job that changed under two minutes ago counts the same, because a resume looks like a first launch. An independent session never gets a row, so the missing row says nothing about it.
5. Codex: ended only when the last turn finished and shutdown is `verified` (`turn-finished`). These are two separate reads today (`runtime/codex/worker-status.ts:63,83`), so the type keeps them apart.
6. Everything else is unknown with its reason.

**What makes a list unreadable** (`runtime/claude/workers.ts`, `crew/gather-liveness.ts`). The process list: a missing `sessions` folder, a failed `ps`, a damaged session file whose process (its file name is the PID) still exists, a Claude caller that does not find its own session, a home that differs from the machine index, or a caller without a Claude session and no confirmed home. The job list: a missing `jobs` folder or a damaged entry that names no job. A damaged job folder affects only its own worker. A parked session is answered by its job. Today a missing `sessions` folder reads as success with nobody alive (`runtime/claude/job-inventory.ts:48`). A Claude update that moves these files must not end every worker.

The pure test is the full table of job × process × `justSent` × `listsComplete`, and turn × shutdown.

### Landed work · `crew/landed-work.ts`

"Delivered" already means a merged or held PR (`crew/completion.ts:37`), so this answer has its own word.

```ts
type LandedWork =
  | { kind: "landed" }
  | { kind: "unfinished"; unsavedEdits: number; folder?: string }
  | { kind: "unknown"; reason: string };

function hasLanded(phase: PhaseCommits, reached: ReachedCommits): LandedWork;            // pure, the only definition
function unlandedPhases(phases: PhaseCommits[], reached: ReachedCommits): Pick[];         // pure, uses it
```

`PhaseCommits` has the phase, every recorded task commit, unpushed ticks, whether something still holds the phase, and the `endHead` of its newest closed launch. `ReachedCommits` says for each commit whether it is on the published shared branch, or why that could not be read. A missing `[handoff]` commit or `Crew:` line is not a reason for unknown. The answer is computed when needed and never stored.

`unlandedPhases` is what dependents wait on from phase 4. Settling a row cannot release a dependent, because the answer does not come from rows. It covers phases marked done in a spec whose lanes merge into `feat/<spec>`, including specs reached through a cross-spec `needs`. A done phase has landed when its PR is merged, when it is a task phase, or when all of these are true:

1. Nothing holds it any more. A worker may still push after its last tick.
2. Every recorded task commit is on the shared branch and no tick is unpushed. `recordedCommit` returns only the last one in list order (`plan/docs/task-evidence.ts:7`), so it is not enough.
3. The commits its closed launch made up to `endHead` are there too. First parent, no merges, as `laneCommitsIn` does today (`crew/lane-close-out.ts:140`). This catches a fix pushed after the last tick. The lane tip itself is no use, because a later phase may already be working there.

With no recorded commit, rule 3 alone decides. With neither commits nor a closed launch the phase counts as landed: older plans have no commits and must not start blocking. A read that fails keeps dependents waiting with the reason.

Take the containment check out of `crew/lane-close-out.ts` and use it here, in `laneFacts` and in `sharedLaneProblem`, so there is one. `ship-completed-phases` needs the same check for release contents and can reuse it.

A phase that is done and has not landed must be offered again so someone merges it back. `dropFinished` (`crew/retirement.ts:43`) removes such an offer today because the board says done. It must keep it until the work lands.

Callers gather `reached` with the board inputs. The picker makes no Git call.

### Holds · `crew/holds.ts`

One list of what occupies work, replacing direct reads of `records.launches`.

```ts
interface Hold { spec: string; target: string; source: "reservation" | "claim" | "row"; run?: string; workerId?: string; liveness: Liveness }
function holdsOf(records: { workers; launches; claims? }, readings: WorkerReadings, released: ReleasedLaunch[]): Hold[];   // only records that hold
function awaitingMergeBack(records): Pick[];   // what dependents wait on until phase 4: every row and reservation
```

- **One rule: a reservation, claim or row holds unless its worker is ended.** No case for hosts or record kinds. Old Claude rows stop holding because their worker is ended (`not-running`), while a running worker that only has a row still holds.
- A record whose launch has a release fact holds only while its worker is seen running. Without this, a stop after the reservation is removed strands a Codex row for good: the handle that proves its end was in the reservation.
- `ReleasedLaunches` comes from one reader per repository. The refusal filters the same read by caller. A damaged file never frees a hold. The line names the file.

**Old Codex rows with no reservation and no fact.** The row id contains the thread id (`runtime/crew-host.ts:66`). Read that thread. A matching title, a finished last turn and verified shutdown is ended. If shutdown cannot be verified without the lost handle, the row holds and its line gives a real next step with the thread id, never "Nothing to do".

In phase 2 dependents keep today's input, every listed row and reservation (`awaitingMergeBack`), passed separately from the holds.

### LaunchReleased · `crew/launch-released.ts`

The fact that a crew launch was closed and its phase may have gone to someone else.

File: `crew/briefs/launch-released-<worker>-<launch>.json`. `<worker>` is a hash of the runtime, source and worker id, using the first 8 characters of a Claude session id, which are its background id. `<launch>` is the launch key. Created with `createExclusive`. Never changed or deleted.

```json
{ "schemaVersion": 1, "launchKey": "…", "target": { "kind": "execute", "spec": "…", "id": "4" },
  "run": "run-….md", "cwd": "…", "source": { "runtime": "claude", "key": "…" }, "session": "…", "backgroundId": "…",
  "startHead": "…", "endHead": "…", "ownCommits": 2, "doneTasks": ["4.1"], "at": "…" }
```

- The worker is in the name, so a lookup reads one worker's files. A damaged file still refuses that worker, for every target, and nobody else.
- It stores no outcome. Whether the work landed can change later.
- `ownCommits` counts non-merge commits between `startHead` and `endHead`. A startup merge of main is not work. `doneTasks` are task ids. `phaseProgress` is not used, because it also changes with a note or a question (`crew/worker-progress.ts:15`).
- When the folder is gone, `endHead` is the tip of its local branch, which can hold commits that were never pushed, else the published lane tip. Heads that cannot be read are left out.
- An old row with no reservation gets no fact. Nothing would read it.
- A launch with no saved worker id gets no fact. The unsent proof in `crew/launch-withdrawal.ts` still applies.

**When it is written.** Every reservation removal goes through `crew/reservation-transaction.ts`. An operation that removes a worker returns the cause with its result, so the type requires it, and the transaction refuses to commit when a worker disappeared without one:

```ts
type Removal = { kind: "released"; fact(): LaunchReleased } | { kind: "withdrawn" };
```

`removeWorker` in `crew/reservations.ts` is the one way to remove a worker, and it takes the cause. The caller supplies a builder (`crew/build-launch-released.ts`), because the fact needs Git and the plan. The transaction calls it after the claim is released, repeats its last checks and writes the fact. This replaces `beforeRemoval` (`crew/reservation-transaction.ts:116`), which only tests set and which skips every removal that leaves other rows.

| Removal | Cause | Fact |
|---|---|---|
| Close-out and settlement | `released` | yes |
| `claim release` by an ordinary session (`crew/independent.ts:137`) | `withdrawn` | no |
| A claim refused after reserving (`commands/claim.ts`), failed placement, unplaced tab | `withdrawn` | no |
| Unsent launch withdrawn (`crew/launch-recovery.ts:71`) | `withdrawn` | no |

A session that releases its phase and takes it again, or retries a refused claim, is never refused by this rule.

**Order.** The fact is written inside `commit`, while it holds the lock of `reservations.json` and after it has compared the text and checked the next document. Those can still refuse, and a permanent fact would then ban a worker that keeps its row. After the fact only a crash or a disk error can stop the removal. A close that repeats after such a stop keeps the first file.

```ts
function readReleased(repository: string, worker: SessionRef): ReleasedLaunch[];   // the one directory reader. Phase 2 adds reading every worker
function refusalFor(released, command: WriteCommand, current: CurrentWork[], cwd: string): string | undefined;   // pure, crew/released-refusal.ts
```

### Ownership check

`refusalFor` decides, with one table test. `current` is the claim or reservation the caller holds now, never one that belongs to a launch with a fact. Between writing the fact and removing the reservation, a worker's own closed reservation would otherwise let it push. Babysit targets are compared through `prClaimId`, because the claim says `pr-B` and the target says `B`.

| Command | Refused when the caller has a fact for |
|---|---|
| `claim take` (also `--take-over`), `phase tick`, `phase note`, `phase park`, `phase unpark`, `question ask`, `question answer` | the same spec and phase |
| `pr open`, `pr hold`, `pr rerun`, `pr merge` | that PR group, or a phase in it, unless it holds current work there |
| `merge-back`, `publish-docs`, `resolve-docs` | any phase of that spec, unless it holds current work in the spec |
| `push` | any launch in this folder, unless it holds current work here |
| `crew message --resume` (Codex) | the thread's launch |

A tick is followed to the phase the task lives in, a question to its phase and a PR number to its group (`crew/write-command.ts`). When that cannot be worked out, the command is refused unless the caller holds newer work in this folder. A damaged file refuses every command in the table.

`crew/ownership-check.ts` builds the check and the entry points pass it in. `dispatchLegacy` requires a `refusal`, so a new entry point has to decide. It runs inside the lease, on entry and when a suspended writer resumes. The doors are `spec.ts` and, for Codex, `ordinary-work.ts`, `ordinary-crew.ts` and `ordinary-planning.ts`.

A released worker may still run `claim release` for its own claim, `session end` and read-only commands.

### Settlement · `crew/settle-launch.ts`

One path closes every ended crew launch, healthy or dead. It replaces the loop in `commands/crew/tick-retire.ts`, which stops at the first failure, and finishes through `finishRetirement`.

**`releaseBackground` is split, not reused whole.** It has its own older test for "ended": exactly one roster job passing `endedJob`, checked twice (`crew/background-admission.ts:171,206`). A crashed or deleted job never passes. Keep the exact row, run text, control, machine revision and compare-and-swap as the fence. Pass `Liveness` in and delete the `endedJob` calls on this path, including `commands/crew/tick-retire.ts:69`.

**Whose runs.** A tick settles its own run, and runs of the repository with no live overseer, using the generation read from that run's file inside the lease. A run with a live overseer is left to it. A Claude tick cannot read a Codex worker, so that worker is unknown and stays, and the reverse. The decision table is a pure function in the same file:

| Liveness | Landed work | Result |
|---|---|---|
| running or unknown | any | leave it |
| ended | landed | close |
| ended | unfinished | close and offer the phase again |
| ended | unknown | close, dependents wait |

**Told to stop.** A person who writes to a Codex worker before it claims its phase stops that phase. The launch closes, the phase gets a `## Stood down` row instead of an offer, and only `crew launch execute` starts it again.

**Nobody's launches** (`crew/settle-claims.ts`). A tick also frees what ended ordinary sessions left: a reservation they took themselves, and a claim without any reservation. No run would close those, and `canDispatch` refuses every launch over them.

**A worker without an id** (`crew/lost-reply.ts`). When the launch reply was lost, the worker is found by identity first: the one Claude job with that name and folder created after the reservation, or the Codex thread whose first input has the saved digest. Then it is judged like any other.

Every tick asks Codex about its threads, also with `--no-launch` and while the crew is paused, because an ended worker closes then too.

Order:

1. Gather liveness and landed work. Stop unless ended.
2. Inside the lease, read both again. Stop if anything changed.
3. Release the worker's own claim, local and origin, by exact match. An execute claim uses `releaseStoppedClaim`. A babysitter claim lives under `prClaimId` and has no receipt, so it needs its own release built on `ownsPrClaim` (`crew/claim-recovery.ts:73`). An already absent claim is success. A claim with no receipt, for example one taken offline, is removed by exact match: same bytes, session, folder and branch, with the origin ref matching or proven absent. It cannot be left, because `canDispatch` refuses any claim on the phase or folder and no new worker would ever reach `claim take`. Both live in `crew/claim-recovery.ts`.
4. Write `LaunchReleased`.
5. Remove the reservation with the existing compare-and-swap.
6. Finish the run file through `finishRetirement`: row, grant, `Continue phase`, `Pending final PR` and log.

The `Closing worker` section stays the journal for step 6. It holds the outcome that the fact leaves out, and `ship-completed-phases` builds on it. It is written before step 3 and withdrawn when a step up to 5 refuses, and the tick goes on to the next launch. It holds one launch, so when step 6 itself fails twice the pass on that run file ends: nothing else could be saved to it either. Other runs continue. Recovery matches by launch key and worker id, not by title as today (`crew/retirement.ts:101`), or a relaunch of the same phase from another run disables this run's tick.

A stop after each step. Each line is one case of one table-driven test:

| Stopped after | Fact | Claim | Reservation | Row | Worker | What holds | Who finishes |
|---|---|---|---|---|---|---|---|
| 2 | no | yes | yes | yes | works as before | the phase | next pass, from 1 |
| 3 | no | no | yes | yes | may claim again and is then running | the phase | next pass, from 1 |
| 4 | yes | no | yes | yes | refused | nothing, unless seen running | next pass, from 5 |
| 5 | yes | no | no | yes | refused | nothing, unless seen running | next pass, 6 from the journal, with no new proof |
| 5, then another run starts the phase | yes | new worker's | new worker's | both | refused | the new worker | next pass, 6 for the old launch only |

Every step returns `Result` with a reason. A failed `Result` is truthy, so callers change in the same commit as the function.

### Retry stop · `crew/attempts.ts`

```ts
function attemptsWithoutProgress(attempts: LaunchReleased[]): number;   // pure, one phase, newest first by `at`
```

Counts from the newest back until an attempt made progress: `ownCommits` above zero, or a done task the attempt before it did not have. A damaged file, or one with no commit count, does not count and does not reset. The oldest attempt has nothing to compare its done tasks with, so they count as progress. Table cases: only a startup merge, only a note, a tick with no commit, and progress then nothing. An explicit `crew launch execute` with a note is not limited.

**Starting a phase again · `crew/closed-work.ts`.** One value built from the closed launches and the unlanded phases. The tick, the targeted launch and the preview all pass it to `selectWork`. It answers four things: the last launch of a phase, the last launch in a folder, whether retries stopped, and which finished phases need a merge back. Closed launches that cannot be read hold every pick.

- A merge back is offered from the unlanded phases that have a closed crew launch, not from the `Continue phase` row. A close that could not tell writes no row. The pick, the request and the brief carry `mergeBack`, and `targeted-launch.ts` checks it again after placement. Such a pick does not wait for other unlanded phases.
- `crew/left-work.ts` holds the words for the next worker and `foreignEdits`, which keeps another phase out of leftover edits. The startup text names edits only until the worker took its claim.
- `trees/` gets a predicate for the idle sessions of the phase's own ended workers (`PlaceDeps.endedWorkers`). A busy one and a person's tab still hold the folder.
- `trees/acquire.ts` fetches before it uses a kept local branch: behind is brought up to date, ahead is kept, diverged is kept and named in the brief. Only origin's own "no such branch" allows a new branch.

### Locks · `workspaces/abandoned-lock.ts`

It replaced `pass-writer.ts`, which covered crew passes only. Its `pass-*` files are still read.

**The record** is `spec-board/lock-owner-<nonce>.json`: host, pid, group, start time, `peers` and the command's first two words. `<nonce>` is the lock's own random id, which stands in its name or token. It is written **before** the lock and deleted after it. A nonce belongs to one process, so a dead process's record can only describe its own locks, whatever holds the shared name `workspace.lock` now. One record covers a nested crew lock, which reuses the nonce, and every suspension.

`peers` are the group members that were already running, without the process's own descendants and without orphans as young as it is.

```ts
type LockState = { kind: "held"; reason: string } | { kind: "abandoned" };
function lockState(owner: Owner | undefined, rows: ProcessTable | undefined, checker: Self): LockState;   // pure, table test
```

A lock is abandoned when its host is this machine, its process is gone or its PID has another start time, and nothing it started is left: no process in its group or with it as parent. Not counted are peers, the checker and its descendants, a process that reused the PID, and a newcomer started by a peer. `interrupted-launch.ts` uses the same function.

On Linux start times come from the clock and an orphan can go to a member of the group. There a live PID always holds and every newcomer counts.

| Moment | Lock | Record | If the process dies here |
|---|---|---|---|
| before the lock | no | yes | the spare record goes with the next lock that is cleared |
| held, also after a suspension | yes | yes | cleared by the next writer it would refuse |
| suspended | no | yes | spare record, as above |
| released | no | removed after the lock | spare record, as above |

- **Clearing** happens in `acquire` and `admit` (`workspaces/lease-admission.ts`). The process list is read twice. A preview (`crewLeaseProblem`) uses `leaseState`, which only looks.
- **Side files.** A dead legacy lock takes its `.lock` and `.tmp-*` files with it. The guard of `workspace.lock` names its process (`claims/crew-lock.ts`), so a kill during a release cannot freeze it.
- The process list for recording is read once per process, about 35 ms. If it cannot be read, the lock is taken without a record.
- A lock with no record holds and says so. Task 3.2 proved that nothing can be known about it.
- `runtime/writer-drained.ts` accepts these files in `spec-board/`.

This covers every lease except sealed publications, which keep their own recovery.

**The prune job** keeps its exact text. Its owner is recorded in the cleanup's folder under the job's token: the launching command while it is `pending`, the cleanup once it is `running`. In `launched` the old rule stays, because the launching command is expected to end. `running.lock` is now a file that names its process.

**Reasons.** `releaseBackground`, `bind` and `cancel` return results. Callers must test `.ok`: a refused result is an object and reads as true.

### Bounded Git

Since 2.97.27 the runner turns the file monitor off for every Git call. On top, `trees/uncommitted.ts` reads the index within 10 s. `git worktree remove` gets five minutes, because a removal stopped halfway leaves a tree that reads as edited. Deleting the branch gets 10 s and `ps` had 5 s already. A timeout stops the cleanup and names the folder.

## 2. Modules and direction

```
commands/crew, commands/claim, board, trees
        │
        ▼
crew/ (gather-liveness, holds, landed-work, launch-released, settle-launch, attempts)   workspaces/abandoned-lock
        │                                                                              │
        ▼                                                                              ▼
runtime/liveness  (pure, types only)                                            core/pid-file
        ▲
        │ facts injected through CrewHost and CrewDeps.machine
runtime/claude, runtime/codex
```

- The entry points build the ownership check in `crew/` and pass it to `runtime/legacy-writer.ts`. That file already imports four crew modules (`:4-8`). Add no fifth.
- `claims/`, `board/` and `trees/` receive a `Liveness` value from their callers. They never import the gatherer. Crew already imports claims, so that import would be a cycle.
- `CrewDeps.workers` (`runtime/worker-readings.ts`) is the port: `claude()` and `codex(refs)`, one answer per ref. `systemCrewDeps(workers)` requires it and `commands/crew/worker-readers.ts` builds it. It replaced `stopped`. `crew/worker-facts.ts` joins what was read to one worker.
- `tests/runtime-boundaries.test.ts` gains three rules: `runtime/liveness.ts` imports no other production module except types, `workspaces` cannot reach host folders, and only the modules listed in that test may read `launches` from the crew records. The last one stops the next reader from inventing another answer.
- Do not use `sessionPresence` as proof. It reports an unloaded Codex thread as absent.

## 3. Readers to move

Phase 2 moves the crew readers: `commands/crew/targeted-launch.ts:64,101`, `crew/ordinary-picks.ts:31-61`, `crew/ordinary-capacity.ts:66-141` including the target refusal by title, `commands/crew/tick-refill.ts:101`, `commands/crew/monitor-status.ts:48`, `commands/crew/overseer.ts:136-148`, `commands/crew/check.ts:34-40`.

Phase 4 moves the rest: `crew/tick-step.ts:17`, `crew/close-out-run.ts:51,80,156`, `crew/completion.ts:61,81`, `commands/crew/tick-selection.ts:163`, `crew/independent.ts:90-108`, `claims/rules.ts:40`, `commands/claim.ts:79`, `claims/live.ts:32`, `trees/find.ts:29,59,81`, `trees/prune-guard.ts:46-55`, `board/claim-index.ts:10`, and the `endedJob` checks in `crew/background-admission.ts:171,206` and `commands/crew/tick-retire.ts:69`.

Done in 4.8. `close-out-run.ts`, `verified-handoff.ts`, `pruned-execution.ts` and `--verified-prune` are deleted, because the tick settles every ended launch itself. `claims/live.ts` asks for evidence about Codex claims. `canContinue` in `tick-selection.ts` and `completion.ts` still let any claim block, since the tick frees ended claims first and reads the board again. `board/claim-index.ts` and `trees/prune-guard.ts` stay as they are.

**Rows in a run's own file.** Rows stay in the files until phase 4, so phase 2 must also let a new launch past an ended row with the same title. `crew/launch-receipt.ts:25,66` refuses it today, after the worker was sent, which leaves "Dispatch unconfirmed" and a held slot. The receipt replaces an ended row of that title in the same write. The row is chosen before the send (`commands/crew/replaceable-rows.ts`), and recovery of a lost receipt uses the same `endedRows`. `crew/ordinary-picks.ts:47-50` and `crew/launch-recovery.ts:65` compare titles the same way. `commands/crew/tick.ts:158` and `commands/crew/continue.ts:66` count rows on purpose, to finish or continue a run, and stay.

Stay strict on purpose: `canDispatch`, the reservation transaction and `releaseBackground`'s compare-and-swap are write fences. `crew/machine-index.ts:163,209` asks whether a repository is fully drained before its enrolment changes, so any leftover row counts until settlement clears it. `crew/machine-accounting.ts:59,91` and `crew/worker-authority.ts:73` match rows to jobs for the same authority check. Phase 2 confirms none of these can refuse an ordinary launch because of an old row, and moves any that can.

`endedLaunchKey` is an older mark for the same fact (`crew/ordinary-recovery.ts:83`, read in `pickup.ts:64`, `independent.ts:98`, `ordinary-capacity.ts:118`). It stays: it marks a launch whose reservation is still there (`ledger/decision-launch-repairs-that-stay.md`).

## 4. Compatibility

| Change | Older reader |
|---|---|
| New `launch-released-*` and `lock-owner-*` files | Not listed by the strict folder readers. Prove it with the frozen readers, including the 2.96.0 lock scan of `spec-board/` |
| `reservations.json` | No new key, state or version |
| Claims | No new key. It would be dropped and break receipt matching |
| Run file | No new section |

Declared changes to earlier decisions: the capacity rule in `codex-runtime-support/ledger/decision-execution-capacity.md` (blocked workers keep their slot) and two rules in `overseer-delivery/ledger/decision-ordinary-admission.md` (an old row still holds a lane, a blocked job with no process stays charged). The phase that changes each one adds a line to that ledger entry.

Older versions ignore the released fact and may still treat an old row as busy in their own launches. The reservation, run-file and crew-folder readers of 2.96.0 (`dc82465f`) are frozen in `tests/fixtures/runtime-2.96.0` and run by `tests/legacy-crew-readers.test.ts`. The lock scan in `workspaces/coordination.ts` is frozen in the same folder.

## 5. Tests

Use the fixture map in the [craft research](research/2026-12-21-craft-one-answer.md). All cases are fast except the frozen readers and real removals. The rules that matter:

- Every gatherer gets a fault loop: each read that fails must give unknown, never ended. Copy `close-gather.test.ts:146`.
- Every rule in a pure function has a table test: liveness, settlement, refusals, retries and lock state. Every gatherer passes on what it read and decides nothing.
- `scripts/phase-tests.ts` leaves out `.git.test.ts` files. Decisions and write order get fast tests. Each phase names the exact command for its real-process replays.
- The incident replays are the acceptance tests: the orphan rows, the stopped cleanup, the late claim, the crashed Claude job, the unloaded Codex thread.
- A killed process is a real child stopped with SIGTERM or SIGKILL. A thrown error runs cleanup and misses the failure.
- The run-file fixture is sanitized: no real session ids, names or private paths.
