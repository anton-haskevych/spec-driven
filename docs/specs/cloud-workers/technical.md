# Cloud Workers: Technical

Paths under `skills/spec/tools/`. Line numbers are 2.101.0. Start from main with PR #145 merged (fast-spec-operations 8, 8a, 9).

## Commit notes (the contract)

```
Slot rules skip days the host is away

Spec-Launch: 7f3c1a
Spec-Task: 9.2.3
```

| Note | On | Meaning |
|---|---|---|
| `Spec-Launch: <id>` | every commit | which launch this belongs to. Another id is ignored |
| `Spec-Task: <task id>` | the commit that finishes a task | several lines allowed |
| `Spec-State: parked` | its own commit, may be empty | the body holds the question and a recommended answer |
| `Spec-State: done` | the last commit | the body holds the result line of each check that ran |
| `Spec-Ack: <n>` | the first commit after message n | the message arrived |

Read with git's own trailer parser (`git log --format='%H%x00%(trailers:unfold,only)%x00%B'`), oldest first.

## `crew/cloud-report.ts` (pure)

```ts
interface CloudCommit { sha: string; body: string; notes: Notes }
interface CloudReport {
  // In the order they were pushed. Each task keeps the commit that names it.
  tasks: { id: string; sha: string }[];
  state: { kind: "working" } | { kind: "parked"; question: string; sha: string } | { kind: "done"; checks: string; sha: string };
  acknowledged: number;
  problems: string[];
}
readReport(commits: readonly CloudCommit[], launch: string, phaseTasks: readonly TaskRef[]): CloudReport
```

`done` counts only at the tip, with every open task named. A parked state ends at the first newer commit that confirms the
answer. Unknown task ids and a missing launch id are problems, never ticks.

## Place

`Worker` gains `place?: "cloud"` (`crew/rules/crews.ts`); absent means this computer. The hub adds the column by itself.
`RuntimeId` stays `claude | codex`. Before that, the crew's two-way comparisons become switches that cover every case, first
of all `crew/start-request.ts:21` and `crew/worker-ports.ts:104`. The host is picked from runtime and place in one function.

## The cloud host (`runtime/claude/cloud-host.ts`)

| Method | How |
|---|---|
| `start` | `claude --cloud <brief>` in a terminal from `Bun.spawn`, from the worker's folder. Reads the session id, then ends the terminal |
| `find` | the launch id on origin's branch, else unknown |
| `list` | from git: last push and state. Never "gone" |
| `send` | `claude -p "<text>" --cloud <id> --output-format json`, numbered |
| `findSend` | `Spec-Ack` |
| `stop` | sends "push and stop"; reports that it can't be proven |
| `lastWords` | body of the last commit |

`WorkerFacts` gains `{ runtime: "cloud", … }`. `livenessOf` answers running after a push within 45 minutes, unknown after
that, and ended only for a checked `done` or a launch the person closed.

## Launch

`crew launch execute <spec> <phase> --cloud`. `babysit --cloud` is refused. Order: admit (no slot, own limit, `slot` stays
null) → folder for the phase as today → claim for `cloud-<worker id>` → branch `cloud/<spec>-<phase>-<launch>` pushed from the
phase branch → start. A project is ready when `ops/src/cloud-setup/start.sh` exists, or `cloud.ready:` in settings names
another file. Without it: refused before anything is taken.

The claim is taken for the worker by the launch, through the claim store, not by `claim take`, which binds it to the
caller's own session. A retry keeps the place of the row it replaces.

## Tick, for each cloud worker

1. Fetch its branch; read the report.
2. New tasks: fast-forward the phase branch in the worker's folder to the newest accepted commit. Not possible: tell the worker.
3. Tick each with its own commit: `recordTick` takes a commit and branch instead of reading HEAD. The push step already
   accepts a commit that is on origin.
4. Parked: ask the question document. Answered: send it, numbered.
5. Done and checked: the handoff's steps in order (doctor, publish or merge back, release the claim), then close the worker.
6. Nothing for 45 minutes: one `Silent:` line, once per silence.

This runs in the crew's scripts, so `oversee-crew.md` says: the overseer writes no code; the scripts carry a cloud worker's
commits. Each step can be repeated: an accepted commit and a ticked task are skipped.

## Brief

Its own renderer beside `crew/brief.ts:20`: the phase entry, tasks with ids, matching ledger rows, notes from the overseer,
the commit notes above, and the checks to run. It names the section *Cloud worker* in `execute.md`, which overrides what a
normal worker does: no claim, no `phase` command, no board, no PR, no handoff command, park through a commit.

## Weekly limit

`cachedUsageUtilization.utilization.seven_day` in `~/.claude.json`, with its age. Missing or older than a day: `unknown`,
and nothing is refused. It is Claude Code's own cache and may change shape: one reader, one test, never a crash.

## Tests

Unit: `readReport` table (order, wrong launch, empty commits, done too early, parked then answered). Rules: cloud workers in
the crew simulator, with lost starts, lost answers, silence, late commits and a closed overseer; no phase is ever built
twice. "Off means off" as in `design.md`. One real-git test: branch in, ticks and a moved phase branch out, run twice.
