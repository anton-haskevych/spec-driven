# Phase 5 — Questions, answers and a stop

**Goal:** the overseer and a cloud worker can talk both ways, and a person can end or bring back a cloud phase.

**Outcome:** a worker's question reaches you in your conversation, your answer reaches the worker, and you can stop it or move the phase back to your Mac.

**Files to touch:**
- skills/spec/tools/commands/crew/message-worker.ts, crew-questions.ts, give-up-worker.ts
- skills/spec/tools/crew/actions/message.ts
- skills/spec/tools/runtime/claude/cloud-host.ts
- skills/spec/oversee-crew.md

## Implementation guidance

Follow `technical.md` → *Tick* steps 4 to 6 and `design.md` → *Edge cases*. A question uses the question document that exists.
Today `crew answer` only saves the answer, so sending it is new.

Say honestly that a stop can't be proven: the launch is closed on our side, and later commits are ignored.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
