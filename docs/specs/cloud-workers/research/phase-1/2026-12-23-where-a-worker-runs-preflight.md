# Phase 1 preflight (2026-12-23)

The plan: `phases/phase-1-where-a-worker-runs.md` with `technical.md` → *The worker row*, *Hosts*. Paths under `skills/spec/tools/`.

## Findings that change the plan

1. **`a row that left counts as ended` breaks the claim without a row.** `claimantOf` (`crew/claimant.ts:17`) invents a worker that is `ended`. For a cloud id
   that would now prove an end, and free a phase that runs (its row can be missing after the hub was replaced: `workers` comes back only from the
   damaged file, `hub/schema.ts`). The made-up cloud worker has to be one that nobody saw leave.
2. **`workerStart` can't answer for the cloud, and must not guess.** `start-request.ts:21` is Claude or Codex. A cloud worker's request is another
   action's (phase 4). `launchPorts.place` refuses a cloud worker before a folder is made.
3. **The real rule and the simulator's check disagree about edits** (recon → *Simulator*). The check is the one that is wrong: `settle-ended.ts:39` says so on purpose.
4. **Nothing in the simulator would notice the worst mistake.** The new check judges from the sessions, not from rows: whoever took its claim and still
   works has it.
5. **`WorkerHosts` with a third key needs a third host in production**, and phase 4 brings it. Until then one that knows nothing: it starts nothing, every
   question gets "unknown". Not one that throws: a row written by a newer version would stop the whole tick.
6. **`tick-crew.ts:179` tells people that a silent worker keeps a slot.** Not true for a cloud worker.
7. **A guard that looks for `host === "claude"` misses `switch` with a `default`**, which compiles with a third key too. The test refuses both.

## Canon against the unit

- **One home for a decision (SRP, OCP).** The next variant is known: `claude-cloud`. What differs by place and is a plain fact (does it have a Claude folder,
  does its ended session stay in a list, can it be told something while it works) is one record. What a host can answer itself (`listNow`) is asked of the host.
- **Dependency rule.** The release rule goes to `crew/rules/`, which reaches no file, Git or clock (`runtime-boundaries.test.ts`). `claimantOf` stays outside:
  `launch/title.ts` reaches the file system.
- **Two steps, because one input is expensive.** What is left in a folder costs two Git calls and is asked only of an ended session. So one rule says
  whether the holder is over and whether its crew goes on, and `releaseOfEnded` says whether the claim goes.
- **Entity invariant.** "A cloud worker's session never changes" belongs to the row's rules: `arrived` writes the host's id to `cloud.session`.
- **Persistence.** Only a column is added. An older plugin saves only fields it knows (`crew-store.ts:134`), so it leaves the column alone.

## Guard blindness

- `fails to compile` holds only for records and for a `switch` without `default` in a function that returns a value.
- "Existing tests pass" proves "off" only when the cloud host in the shared fixtures throws. With the silent production host a call would go unnoticed.

## Amendments

1. `runtime/identity.ts`: `cloudId(workerId)` and `isJudgedByClaudesList(id)`. The five judges, `blindness` and `crew-commands.ts:36` ask it.
2. `runtime/liveness.ts`: `CloudFacts = { runtime: "claude-cloud"; seen: "working" | "left" | Unread }`. `left` is an end with a proof of its own.
3. `runtime/worker-host.ts`: `HostKey`, `WorkerHosts = Record<HostKey, WorkerHost>`. `crew/rules/crews.ts`: `CloudRun { branch; session? }`, `hostKey`.
   Later fields come with the phase that writes them.
4. `admit` takes `cloud: true`: id, branch, no slot, no crew limit. The limit of three is phase 4 (task 4.3).
5. `wokenUp` refuses a cloud worker.
6. `crew/rules/claim-release.ts` with the decision, used by `settle-ended.ts` and the simulator.
7. Simulator: the shared rule, the new check, a cloud host that throws unless a story put a cloud worker there, and two stories.
8. A cloud host that throws in `crew-fake-deps.ts` and `lane-world.ts`.
9. Old-file readers use `isRuntimeId` and records too, so the boundary test needs no exception.

## Defaults applied

- One commit per task group, in the order of the phase file: pin, rule, host key, row, readers.
- The board keeps showing a cloud claim as any claim it can't judge. Its mark is task 4.5.

## Forks for you

None.
