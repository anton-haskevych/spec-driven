# Phase 4 — Crew rules as plain functions, with a simulator

**Goal:** The rules for places, workers and waiting crews are plain functions, tried against thousands of random orders of events.

**Outcome:** nothing you'd notice yet, but crew bugs get found before a release instead of by you. Low risk.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `crew/rules/places.ts`, `crew/rules/worker-life.ts` (new)
- `crew/slot-queue.ts`, `crew/ordinary-capacity.ts`, `crew/reservations.ts`, `crew/settle-launch.ts`, `crew/tick-step.ts`
- `tests/simulator/` (new)

## Implementation guidance

Start from what is pure today: `allocate`, `nextSlot`, `executionRoom`, `settlementOf`, `livenessOf`. Pull the decisions out of the mixed files wave 1 lists (capacity, closing, ownership). Pass in time and ids.

Write the simulator while pulling, not after. Each rule in `technical.md` §7 is one check. Replay the known incidents as named cases: a finished worker nobody noticed, a launch that failed while another spec saved, a lost launch reply, a place left taken after a failed start, a question that stopped the whole crew.

A demo in the journal ran 1.2 million events on `allocate` in 0.4 seconds, so a wide search fits in `verify`.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `fast-check` is a dev dependency. It must not reach the shipped package (`packaged-imports.test.ts`).
- Keep one small real case per outside boundary. A simulator can't prove Git or a host.
