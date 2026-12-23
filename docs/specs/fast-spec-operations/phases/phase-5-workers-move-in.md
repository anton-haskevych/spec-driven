# Phase 5 — Workers and slots move into the hub

**Goal:** Runs, workers, slots and the queue live only in the hub.

**Outcome:** crews stop getting stuck on old notes, locks and half-finished launches, and specs no longer block each other's launches. Highest risk of the spec: restart all sessions after this release.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `crew/worker-store.ts` (new), `crew/run-store.ts` (new), `crew/import-old-state.ts` (new)
- `crew/*`, `commands/crew/*`, `launch/*`, `runtime/legacy-writer.ts` (the version gate)
- `skills/spec/oversee-crew.md`, `crew-brief.md`

## Implementation guidance

Write the stores first and run the simulator's steps against them. Then switch every reader and writer, then delete.

The import follows `technical.md` §8. Read the real files of this repo and CRM as fixtures with ids and paths replaced. CRM had 33 launched rows, 3 reservations and 1,026 leftover row files on December 22.

A launch becomes three steps in the hub: take the slot and target, start through the adapter with the identity saved before any work is sent, save the outcome. A crash between them leaves a row that says so, and the next look settles it by identity.

The run file's prose parts (questions, log) become rows. The overseer reads them through `crew tick` as today. The overseer is a column of the run. Taking over is one change to it, checked in the same transaction, whichever app asks and with workers running. The next write of the old overseer fails that check. This replaces the paused-only rule of phase 2b.

`overseer-continuity` waits for this whole spec, so nothing has to be agreed first (`ledger/decision-order-with-overseer-continuity.md`). It asked for two things on `runs`: a new `id` for every start, also under the same name, and `finished_at`. It adds its own tables for the rest.

The coordinator keeps its job but holds its turn in the hub. Any version may take over, and every command works without it.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- **From phase 4.** `CrewStore` (`crew/actions/worker-row.ts`) is the store to build: `read` and one synchronous `change`. Give the simulator's `computer()` that store on a temporary file and run the same events. `tests/simulator/crews-in-memory.ts` shows the limits the tables have to enforce.
- `changeWorker` returns no event. The state before and after says which one it is, and `starting` to `uncertain` is bookkeeping without one.
- Not decided yet, because only the callers know: what the wait last reported about a worker, the facts closing keeps for retry limits (`endHead`, own commits, done tasks), and a message to a worker that still runs whose arrival nobody can confirm. Today that one blocks closing.
- `Worker.sender` is the launching process. `isGone` has to be true only when that process and everything it started are gone, as `exitedPreparation` does today.
- Take the files of phase 4 out of `ignore` in `knip.jsonc`.
- Six slots are shared by all projects. Move every enrolled clone before counting them in the hub, or an old worker elsewhere is missed.
- `crew/` has 84 files. Before switching, write down which stay and where, so the new stores don't become the 85th to 90th.
- `crew-members.json` goes here, so record every known clone in `clones` first. Phase 8 needs that list.
- A phase given back by an open session, a start that was refused and a worker that ended leave in three different ways (`technical.md` §1, rule 5). With only one of them, an open session could not take its next phase in the same folder.
- Claims, the queue of unsent changes and the writer lease still live in files until phase 8. Commands that write them pass the version gate too.
- Update "Where state lives" in `AGENTS.md`.
- Reading a missing `reservations.json` as "no workers" is what older code does. That is why the floor file comes before moving anything.
- Moving or restoring a project folder voids today's machine index for every project. The hub must not have that weakness.
- Delete CRM's leftover `crew-rows-*` files as part of the import.
- `hub/schema.ts` is at 2 since phase 6. The crew tables come with 3. `knip.jsonc` ignores only `hub/{wait,events}.ts` now.
