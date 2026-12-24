# Phase 2 preflight: from a cloud worker's commits to ticks

## Findings that change the plan

1. **"Nothing new is needed" in the push step is false.** `publish/push-commit.ts:28` gives every cloud commit back while the phase's
   branch is in the clone. The step must know that the caller named the commit. It can't be guessed from Git: a commit whose session reset
   its branch looks the same (local branch is behind it).
2. **`readReport(commits, phaseTasks)` can't follow a moved task.** With one phase's tasks, "moved" and "unknown" look the same. It needs every
   phase of the spec.
3. **Following any id as `findTask` does would tick other phases.** A worker that writes 9.3 for 2.3, or fast-forwards another worker's
   commits, would close another phase's task. Ids stay with a task that moves, so only `<this phase>.<n>` can have moved away from here.
4. **A named commit has no guard for the default branch** (`publish/push.ts:101` looks at HEAD only).
5. **A repeat by another overseer is refused**, not "already done" (`plan/record-tick.ts:92`). After a takeover the same branch is read again.
6. **One trailer placeholder instead of four.** `%(trailers:key=A,key=B,…,separator=%x1f)` keeps the names, so an empty
   `Spec-Session:` is told apart from none, and a note Git didn't read is found by comparing with the message.

## The canon against the plan

- Dependency rule: `readReport` decides, `read-cloud-branch.ts` runs Git and only splits text. The rule imports `core/gate` and types.
- SRP: `recordTick` keeps deciding whether a task may close. Which commit closes it is a step of its own beside `tickCommit`.
- Published language: the saved tick gains one optional field. Older versions drop such a tick and say so. The task stays open.
- House idiom: rules are functions over plain data with a table test (`crew/rules/release-hold.ts`). Failures to read are `Result`.

## The amended plan

1. `crew/rules/cloud-report.ts`: `readReport(commits, phaseId, phases)`, `phases` as `Pick<PhaseDoc, "id" | "tasks">[]`, so a joined plan's phases fit.
   - Tasks: first commit that names an id wins, so reading again gives the same pairs. `Gate:` tasks and unknown or foreign ids are problems.
   - Parked: the text without notes is the question. Ends at a newer commit with a higher `Spec-Ack` than any before.
   - Done: only the tip, every open task of the phase named (approvals aside), and a body with results. Else a problem, and the state stays.
   - Problems: a note Git didn't read, a note name nobody knows, a state or number that isn't one. One goes away when a later commit says it properly.
2. `crew/read-cloud-branch.ts`: `readCloudBranch(git, { base, tip }): Result<CloudCommit[]>`. Brings base and tip first.
3. `phases/tick.ts` `TickRequest.commit?: { sha, branch? }`. `phase tick … --commit <sha> [--branch <name>]`. A spec in files refuses it: nothing there names commits.
4. `plan/record-tick.ts`: `tickNamed` beside `tickCommit`. `TickIntent.named?: true`. The same commit again is `unchanged`, whoever asks.
5. `publish/push-commit.ts`: for a named commit the local branch isn't asked. Origin's still is: a branch that moved gives the tick back.
6. `knip.jsonc`: both new files wait for phase 4a (the phase file says 4).
7. `technical.md` and the phase file are corrected.

## Defaults applied

- The CLI flag exists now, so the trial by hand can tick from a cloud branch before `--cloud` does.
- The real-Git case goes into `record-tick.git.test.ts`.

## Forks for you

None.
