# Dead workers never block — Technical

Paths start at `skills/spec/tools/`. Ground truth: [stuck records](research/2026-12-21-wave-1-stuck-records.md), [proof and consumers](research/2026-12-21-wave-2-proof-and-consumers.md), [craft](research/2026-12-21-craft-one-answer.md), [architecture council](research/2026-12-21-architecture-council.md). Line numbers are from `1ba15364`. Recheck them before editing.

## 1. Contracts

### Process probe · `core/pid-file.ts`

```ts
type ProcessState = "alive" | "gone" | "unknown";
function probeProcess(pid: number, probe?: Probe): ProcessState;   // gone only on ESRCH
```

`isAlive` stays for its current callers until each is reviewed. It reads any error except EPERM as dead.

`sessions/proc-starts.ts` keeps `verifySessionProcesses` and gains a form that returns each session with its verdict (`live`, `gone`, `reused`) instead of dropping dead ones (`:61`). Start times are compared in UTC. A failed `ps` fails the read, as today.

### Liveness · `runtime/liveness.ts`

Pure. Imports types only. Shape follows `close/verdict.ts:47-86`.

```ts
type EndProof = "job-settled" | "process-gone" | "pid-reused" | "turn-finished" | "not-running";
type Liveness =
  | { kind: "running" }
  | { kind: "ended"; proof: EndProof }
  | { kind: "unknown"; reason: string };

type WorkerFacts =
  | { runtime: "claude"; job?: JobFact; process?: ProcessFact; listsComplete: boolean; problem?: string }
  | { runtime: "codex"; turn?: "running" | "finished"; problem?: string }
  | { runtime: "other-machine" };

function livenessOf(facts: WorkerFacts): Liveness;
```

Rules, in order:

1. Another machine is unknown.
2. A live process, or a running Codex turn, is running.
3. Claude: a settled job is ended (`job-settled`). A saved process that is gone or reused is ended, even when the job file still says working or blocked.
4. Claude: no job and no process, with the job and session lists both read in full, is ended (`not-running`). `listsComplete` is false when any entry failed to read and cannot be tied to another worker.
5. Codex: ended only when the last turn finished and shutdown was verified (`turn-finished`). Unloaded, unfinished or unreadable is unknown.
6. Everything else is unknown with its reason.

### Delivery · `crew/delivery-evidence.ts`

```ts
type Delivery =
  | { kind: "delivered"; head: string }
  | { kind: "unfinished"; unsavedEdits: number; folder?: string }
  | { kind: "unknown"; reason: string };
```

Built from the existing checks in `crew/verified-handoff.ts` and `crew/worker-progress.ts`. A missing `[handoff]` commit or `Crew:` line is not a reason for unknown.

### Holds · `crew/holds.ts`

One list of what occupies work, replacing direct reads of `records.launches`.

```ts
interface Hold { spec: string; target: string; source: "reservation" | "claim" | "row"; run?: string; workerId?: string; liveness: Liveness }
function holdsOf(records: Participant, facts: FactsById): { busy: Hold[]; undelivered: Pick[] };
```

- `busy` has reservations and claims that are running or unknown. It has a row only when the row has neither and is a Codex row, or a Claude row while `listsComplete` is false.
- `undelivered` has every row of the same spec whose work is not proven on the shared branch. `waitsOnOpenLane` reads this, not `busy`. Until phase 4 it stays "row still listed".

### LaunchReplaced · `crew/launch-replaced.ts`

File: `attemptFile(reservation) + ".replaced"`, next to `.message` and `.unsent`. Created with `createExclusive`. Never changed or deleted.

```json
{ "schemaVersion": 1, "launchKey": "…", "target": { "kind": "execute", "spec": "…", "id": "4" },
  "run": "run-….md", "source": { "runtime": "claude", "key": "…" }, "session": "…", "backgroundId": "…",
  "startHead": "…", "endHead": "…", "progress": "…", "outcome": "delivered | unfinished | unknown", "at": "…" }
```

- Written from the exact row being removed, for every release, delivered or not.
- `session` or `backgroundId` is required. A row with neither is not settled here. The unsent proof in `crew/launch-withdrawal.ts` still applies.
- An unreadable file counts as replaced for its own launch key. It never frees anything.

```ts
function replacedLaunch(common: string, caller: SessionRef): Result<LaunchReplaced | undefined>;
```

Lookup scans `pickup-*.replaced` names in `crew/briefs/` and matches the session id, or the background id as its prefix. Measure it on a folder of 1,000 briefs. Add an index only if it costs more than 20 ms.

### Ownership check

`replacedLaunch(caller)` refuses when the caller's launch was replaced for this target. It runs before the effect and again inside the lease.

| Command | Claude | Codex |
|---|---|---|
| `claim take`, also with `--take-over` | `runtime/legacy-writer.ts` dispatch, before `reserveIndependent` | `runtime/codex/ordinary-work.ts`, where a missing row falls through |
| `phase tick`, `phase note` | same dispatch | same guard (`phaseGuard`) |
| `merge-back`, `push`, `publish-docs` | same dispatch | same guard, which these skip today |
| `crew message --resume` | n/a | refused |

A replaced worker may still run `claim release` for its own claim, `session end` and read-only commands. Sessions that never belonged to a crew have no fact and see no change.

### Settlement · `crew/settlement.ts` and `crew/settle-launch.ts`

`settlement.ts` is the pure table from `design.md`. `settle-launch.ts` is the only code that clears a dead launch. Order:

1. Read liveness. Stop unless ended.
2. Write `LaunchReplaced`.
3. Read claims and liveness again.
4. Release the worker's own claim, local and origin, by exact match (`releaseStoppedClaim`).
5. Remove the reservation with the existing compare-and-swap.
6. Remove the row and append one log line.

A replaced fact with records still present means "finish from step 3". Every step returns `Result` with a reason. A failed `Result` is truthy, so callers change in the same commit as the function.

### Locks · `workspaces/abandoned-lock.ts`

New locks get a second file, `spec-board/lock-owner-<nonce>.json`, with host, pid, start time, process group and command. The lock file keeps its name and content, so older versions still read it. The owner file is written first and removed last. An owner file with no lock is ignored and removed.

A lock clears when all hold:

- its host is this machine,
- its process is gone, or the PID has another start time,
- no process has its group or has it as parent,
- for a lock without an owner file, no process under the lock's folder scope started between the lock's creation and now with a plugin or Git command,
- its content and inode are unchanged when it is removed.

Otherwise it holds and names the surviving process or the missing evidence. This covers `spec:`, `edit:`, `prepare:` and `pickup:` scopes. Sealed publications keep their own recovery. The prune job record (`trees/prune-background.ts`) clears by the same proof. Its rule that a parent's exit alone proves nothing stays true.

### Bounded Git

`core/run.ts` applies the monitor bypass and a time limit to `git ls-files` as it does to `git status --porcelain`. `git worktree remove`, branch deletion and `ps` in the cleanup path get time limits. A timeout stops that cleanup, releases its lock and reports the folder it was reading.

## 2. Modules and direction

```
commands/crew, commands/claim, board, trees
        │
        ▼
crew/ (gather-liveness, holds, delivery-evidence, launch-replaced, settle-launch)   workspaces/abandoned-lock
        │                                                                              │
        ▼                                                                              ▼
runtime/liveness  (pure, types only)                                            core/pid-file
        ▲
        │ facts injected through CrewHost and CrewDeps.machine
runtime/claude, runtime/codex
```

- `CrewHost.stopped` returns a reason per worker. Today an empty list means both "could not read" and "none finished" (`runtime/codex/worker-status.ts:106-122`).
- `tests/runtime-boundaries.test.ts` gains two rules: `runtime/liveness.ts` imports no other production module except types, and `workspaces` cannot reach host folders.
- Do not use `sessionPresence` as proof. It reports an unloaded Codex thread as absent.

## 3. Readers to move

Phase 2 moves the crew readers: `commands/crew/targeted-launch.ts:64,101`, `crew/ordinary-picks.ts:31-61`, `crew/ordinary-capacity.ts:66-141` including the target refusal by title, `commands/crew/tick-refill.ts:101`, `commands/crew/monitor-status.ts:48`, `commands/crew/overseer.ts:136-148`, `commands/crew/check.ts:34-40`.

Phase 4 moves the rest: `crew/tick-step.ts:17`, `crew/close-out-run.ts:51,80,156`, `crew/completion.ts:61,81`, `commands/crew/tick-selection.ts:163`, `crew/independent.ts:90-108`, `claims/rules.ts:40`, `commands/claim.ts:79`, `claims/live.ts:32`, `trees/find.ts:29,59,81`, `trees/prune-guard.ts:46-55`, `board/claim-index.ts:10`.

Stay as write fences: `canDispatch`, the reservation transaction, `releaseBackground`'s compare-and-swap.

## 4. Compatibility

| Change | Older reader |
|---|---|
| New `.replaced` and `lock-owner-*` files | Not listed by the strict folder readers. Prove it with the frozen readers |
| `reservations.json` | No new key, state or version |
| Claims | No new key. It would be dropped and break receipt matching |
| Run file | No new section |

Older versions ignore the replaced fact and may still treat an old row as busy in their own launches. Freeze the reservation, run-file and crew-folder readers from 2.96.0 (`dc82465f`) the way `runtime-legacy-readers.git.test.ts` freezes 2.51.0.

## 5. Tests

Use the fixture map in the [craft research](research/2026-12-21-craft-one-answer.md). All cases are fast except the frozen readers and real removals. The rules that matter:

- Every gatherer gets a fault loop: each read that fails must give unknown, never ended. Copy `close-gather.test.ts:146`.
- The incident replays are the acceptance tests: the orphan rows, the stopped cleanup, the late claim, the crashed Claude job, the unloaded Codex thread.
- A killed process is a real child stopped with SIGTERM or SIGKILL. A thrown error runs cleanup and misses the failure.
- The run-file fixture is sanitized: no real session ids, names or private paths.
