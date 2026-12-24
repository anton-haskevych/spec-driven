# Phase 1 — Where a worker runs is separate from who it is

**Goal:** the crew can hold a worker whose place is the cloud, and nothing behaves differently yet.

**Outcome:** nothing you'd notice; it makes sure the cloud can be added without touching how Claude and Codex workers run today.

**Files to touch:**
- skills/spec/tools/crew/rules/crews.ts, crew/worker-ports.ts, crew/start-request.ts
- skills/spec/tools/commands/crew/launch-worker.ts
- the hub schema
- tests/simulator/

## Implementation guidance

Follow `technical.md` → *Place*. First pin today's behaviour: saved copies of the Claude and Codex start requests, and a row saved
by 2.101.0 that still loads. Then turn the crew's two-way comparisons into switches the compiler checks. Then add the place.

Only the crew's 20 lines are in scope. Leave the 43 others: claims and board sessions keep Claude and Codex.

Base on main after PR #145. `fast-spec-operations` 9a, 10 and 11 edit crew files too: look at what is in flight first.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
