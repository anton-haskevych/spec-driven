---
work: code
code: true
---

# Phase 5 — Cloud starts send first

**Goal:** A cloud start sends what its worker needs and then starts.

**Outcome:** A cloud worker starts on the first try with the newest plan and documents. A start can take a few seconds longer.

**Files to touch:**
- `skills/spec/tools/crew/{publication,verify-start}.ts`
- `skills/spec/tools/commands/crew/{cloud-steps,launch-worker}.ts`
- `skills/spec/tools/plan/send-first.ts`

## Implementation guidance

A cloud worker sees only GitHub. Today a start refuses when a change of its spec is unsent. Once plan changes save locally (phase 6) that would be the normal case. So this lands first. Read [Cloud starts](../technical.md#cloud-starts).

Send the changes of this spec and of the specs it builds on, wait until GitHub has them, then go on. A change that can't be sent keeps today's message.

Merge the newest main into the worker's branch every time. The code skips it without a shared branch. That a worker really got old documents was not observed, so show it in the test first.

The overseer stays on this Mac and follows, answers and collects as today. A cloud worker gets no plugin commands.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
