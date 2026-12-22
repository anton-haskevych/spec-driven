# Phase 5 — Workers and places move into the hub

**Goal:** Runs, workers, places and the queue live only in the hub.

**Outcome:** crews stop getting stuck on old notes, locks and half-finished launches, and specs no longer block each other's launches. Highest risk of the spec: restart all sessions after this release.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `crew/worker-store.ts` (new), `crew/run-store.ts` (new), `hub/import-crew.ts` (new)
- `crew/*`, `commands/crew/*`, `launch/*`
- `skills/spec/oversee-crew.md`, `crew-brief.md`

## Implementation guidance

Write the stores first and run the simulator's steps against them. Then switch every reader and writer, then delete.

The import follows `technical.md` §8. Read the real files of this repo and CRM as fixtures with ids and paths replaced. CRM had 33 launched rows, 3 reservations and 1,026 leftover row files on December 22.

A launch becomes three steps in the hub: take the place and target, start through the adapter, save the session. A crash between them leaves a row that says so, and the next look settles it by identity.

The run file's prose parts (questions, log) become rows. The overseer reads them through `crew tick` as today. Agree the run's columns with `overseer-continuity` before switching, because that spec reads them.

The coordinator keeps its job but holds its turn in the hub. Any version may take over, and every command works without it.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Reading a missing `reservations.json` as "no workers" is what older code does. That is why the floor file comes before moving anything.
- Moving or restoring a project folder voids today's machine index for every project. The hub must not have that weakness.
- Delete CRM's leftover `crew-rows-*` files as part of the import.
