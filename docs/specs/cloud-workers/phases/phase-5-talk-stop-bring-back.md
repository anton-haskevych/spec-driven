# Phase 5 — Questions, answers and a stop

**Goal:** the overseer and a cloud worker can talk both ways, and a person can stop, bring back or move a phase.

**Outcome:** a worker's question reaches you in your conversation and your answer reaches the worker. You can stop it, bring it back, or move a phase from your Mac to the cloud.

**Files to touch:**
- skills/spec/tools/commands/crew/message-worker.ts, give-up-worker.ts, launch-worker.ts, tick-selection.ts
- skills/spec/tools/crew/closed-work.ts, crew/ended-work.ts, crew/actions/message.ts
- skills/spec/tools/crew/rules/cloud-step.ts, crew/actions/carry-cloud.ts
- skills/spec/tools/runtime/claude/cloud-host.ts
- skills/spec/oversee-crew.md

## Implementation guidance

Follow `technical.md` → *Messages* and *Silence, stop, bring back, move*, and `design.md` → *Edge cases*. A question uses the
question document that exists. `crew ask` and `crew answer` are for questions that are on no board, so they stay as they are. Each tick looks at
the question document and sends an answer, whoever gave it and wherever. `crew message` refuses a Claude worker that runs today.

The overseer closes a silent launch by itself, because nobody reads its branch any more. `crew give-up` keeps asking the person for
local workers: there two sessions could write in one folder. The crew starts unfinished phases again by itself, first in line. So a
stop and a move are saved on the row before the worker ends.

Starts after both 4 and 4a. It joins them: the first run from start to delivery in the simulator belongs here.

Say honestly that a stop can't be proven: the launch is closed on our side, and later commits are ignored.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
