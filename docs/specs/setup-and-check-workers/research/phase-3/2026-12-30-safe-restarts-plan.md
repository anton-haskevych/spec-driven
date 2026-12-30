# Phase 3: plan before the challenge (2026-12-30)

Paths are under `skills/spec/tools/` unless they start with another folder.

## What the code does today

- `measure` (`crew/worker-ports.ts:58`) writes a `Closing` when a worker ends. Its tasks come from `doneTaskIds` (`crew/finished-work.ts:15`), without times. When the board can't be read, `joined` answers nothing and the files are asked, whose phase has no tasks. So "unreadable" looks like "none done".
- `attemptsWithoutProgress` (`crew/attempts.ts:7`) drops a try without `ownCommits`, counts any commit (a saved note too), and compares the first try with nothing.
- `closedWork().stopped` is its only caller. The tick, `crew launch`, `hasWorkForCrew`, `endLine` and `wordsOfStopped` ask that.
- `noProgress` (`commands/crew/tick-selection.ts:146`) prints the last words of the session and never the note.
- The next worker gets the note through *Required handoffs* (`context/packs.ts`, `workerNotes`). Without a note nothing tells it that somebody was there before.

## Changes

1. **Text** (`references/without-code.md`): before each outside change look whether it already happened, note or not. Then `phase note` with what, where and how to check it, together with what still counts from the old note. Then the change. When looking can't settle it, park. `worker.md` and `oversee-crew.md` say what counts as a try for work without code.
2. **Brief** (`crew/launch-ports.ts`, `crew/prepare-worker.ts`, `crew/brief.ts`): when an earlier worker of the same setup or check phase ended, a line says so and tells the new one to look first. Not for one that only finishes.
3. **Tasks with times** (`crew/finished-work.ts`, `crew/worker-ports.ts`): `Closing` gets `doneSinceLaunch`, the ids whose `doneAt` is not before `madeAt`. Only for a plan on the board. A board that can't be read gives no tasks at all.
4. **Counting** (`crew/attempts.ts`): takes the workers' `launch` and `closing`. For setup and check only `doneSinceLaunch` is progress. Tasks that couldn't be read: no progress. A plan in files: as today. A row without `launch.work`: as today.
5. **Line** (`commands/crew/tick-selection.ts`): for setup and check "2 tries ended without a finished task. Not trying again. Its note says: …", then the last words when there are any.
6. **Simulator** (`tests/simulator/`): a setup phase with an outside change that can be repeated, a note that outlives the worker, checks written apart from the rules. A worker that doesn't look and a crew that doesn't stop must both be noticed.

First test: `attempts.test.ts`, a setup try whose only finished task was done before its launch. Fails today, because the first try is compared with nothing.
