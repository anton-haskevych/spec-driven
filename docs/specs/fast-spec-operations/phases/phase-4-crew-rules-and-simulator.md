# Phase 4 — Crew rules as plain functions, with a simulator

**Goal:** The rules for slots, workers and waiting crews are plain functions, tried against thousands of random orders of events.

**Outcome:** nothing you'd notice yet, but crew bugs get found before a release instead of by you. Low risk.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `crew/rules/slots.ts`, `crew/rules/worker-life.ts`, `core/run-action.ts`, `crew/actions/launch.ts`, `crew/actions/close.ts`, `claims/release.ts` (new)
- `scripts/phase-tests.ts` (repo root)
- `crew/slot-queue.ts`, `crew/ordinary-capacity.ts`, `crew/reservations.ts`, `crew/settle-launch.ts`, `crew/tick-step.ts`
- `tests/simulator/` (new)

## Implementation guidance

Start from what is pure today: `allocate`, `nextSlot`, `executionRoom`, `settlementOf`, `livenessOf`. Pull the decisions out of the mixed files wave 1 lists (capacity, closing, ownership). Pass in time and ids.

Write the simulator while pulling, not after. Each rule in `technical.md` §7 is one check. Replay the known incidents as named cases: a finished worker nobody noticed, a launch that failed while another spec saved, a lost launch reply, a slot left taken after a failed start, a question that stopped the whole crew.

A demo in the journal ran 1.2 million events on `allocate` in 0.4 seconds, so a wide search fits in `verify`.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `ship-completed-phases` ships `crew/rules/release-hold.ts` (`mayStart`, `mayPush`) and `crew/rules/release-contents.ts` before this phase. Use them in the simulator. Two named cases: a release and a claim at the same moment, in both orders, and a claim between the recorded merge and `crew continue`.
- A pause lost to a takeover, reproduced on 2.99.0: `crew pause` writes its marker and waits for the lock, another session takes over with `--replace`, and the crew keeps running. The leftover marker then blocks the new overseer's `crew pause` and `crew handoff` until `crew resume`. Cause: `pauseIdentity` (`crew/run-authority.ts`) hashes the overseer's token, and `transfer` (`commands/crew/overseer.ts`) doesn't look for a waiting pause. The replay is in the main checkout, `.git/evidence/fast-spec-operations/pause-during-takeover.test.ts`. Phase 5 fixes it.
- The rules only say what to do. Lost replies and half-finished launches happen while doing it, so `core/run-action.ts` runs in the simulator too, with a crash before and after every step. It gets its store as an interface with one in memory. Phase 5 adds the real one.
- These files have no caller before phase 5 either. Add them to the exception in `knip.jsonc`.
- `fast-check` is a dev dependency. It must not reach the shipped package (`packaged-imports.test.ts`).
- Keep one small real case per outside boundary. A simulator can't prove Git or a host.
