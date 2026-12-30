# Phase 6: recon, preflight and plan (2026-12-30)

Paths are under `skills/spec/tools/`. The council's changes are in the note beside this one.

## The seam

A cloud worker pushes to its own branch. A crew's tick runs `carryCloudWork` (`commands/crew/cloud-ports.ts`) → `carryObserved` → `carry` (`crew/actions/carry-cloud.ts`):

1. `localCloudHistory` (`crew/read-cloud-branch.ts:6`) asks Git for four note names.
2. `readReport` (`crew/rules/cloud-report.ts`) turns commits into `tasks`, `state` and `problems`. `finishedTasks` keeps the first commit of a task. `noteProblems`, `unreadNotes` (`NAMES`, `NOTE_LINE`) and `doneAtTip` judge the notes.
3. `nextCloudStep` picks `land` while a named task is open, then `deliver`.
4. `land` brings the branch home and calls `ports.tick`, which is always a commit tick (`commands/crew/cloud-board.ts:60`). `recordTick` refuses that for a phase without code.
5. `deliver` ends in `deliverPhase` (`crew/deliver-lane.ts`), which asks `bringLaneBack`. For `work/alpha/2` that says "is not a lane" with a shared branch, and `shipsAlone` without one.
6. `endLine` (`crew/ended-work.ts`) already uses `finishedLine` for these phases, so what was seen and the leftovers are told once `end` ran.

## What the phase file says and the code doesn't

- `cloudLane` (`commands/crew/cloud-steps.ts:47`) already asks `assignedPlace`, which knows own places since phase 2. Only its test is missing.
- The observer (`crew/cloud-observer.ts:80`) reads reports with no phases, so the kind has to come from the worker's row and not from the board.
- `readReport` runs twice over the same commits to find what was not said yet, so a problem's text may depend only on the commits, the row and the board.

## Plan

1. **Read the note.** `Spec-Evidence` in `NOTES`, `NAMES`, `NOTE_LINE`. `CloudQuestion` gets `work` from `worker.launch.work`. A phase that ships closes with `Spec-Task`, any other with `Spec-Evidence`. No kind in the row means code, because older versions sent nothing else.
2. **When evidence counts.** One id in the note, one such note per commit, a task of the own phase that is there now, no approval, and a commit text. Otherwise a problem says what to write. The newest commit wins. A report's task gets `seen`, the text.
3. **The kind is compared before each tick** (`land`), with the phase read again. When it changed, the step waits with a line for the overseer, who can bring the worker back. A worker told to leave still leaves (`isOverdue`).
4. **The tick.** `tick` in `cloud-board.ts` sends `evidence` when the task has `seen`: `<text on one line> · cloud worker, <day>, commit <sha7>`. A full commit id in the text is shortened, because evidence that begins with one is read as a code tick (`plan/ops/tick.ts` `PUSHED_COMMIT`, `plan/docs/task-evidence.ts`) and would be refused for ever.
5. **After the tick.** Evidence pushed after the last carried commit for a task that is closed, with other evidence than this commit, goes to the overseer through `ports.report`. Said once, right before `carried` moves on.
6. **What leaves.** `deliverPhase` asks the layout whether its branch is an own place, before `bringLaneBack`. `shipAlone` becomes `publishDocsThenPush`, and both use it.

New pure file `crew/rules/cloud-evidence.ts`: the line of evidence, whether the kind changed. `cloud-report.ts` keeps reading notes (173 lines), `carry-cloud.ts` has 224 of 250.

## First test

`tests/cloud-report.test.ts`: a check phase, `Spec-Evidence: 2.1` with a text → `tasks: [{ id: "2.1", sha, seen }]`, no problems. Fails today with "nobody reads Spec-Evidence". Command: `bun test ./skills/spec/tools/tests/cloud-report.test.ts`.

Then: the tick and the changed kind through the real `cloudPorts` on the fake record (`tests/cloud-in-hub.ts`), and in real Git `tests/cloud-launch.git.test.ts`: a check without and a setup with a shared branch, from `cloudSteps.publish` to the finished line. The cloud is closed to them, so the test makes the row itself.

## Defaults applied

- Evidence for a task that moved to another phase doesn't count, and the worker hears it.
- The day is that of the tick.
