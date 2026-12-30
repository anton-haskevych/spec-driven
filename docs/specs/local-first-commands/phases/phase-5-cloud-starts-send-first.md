---
work: code
code: true
---

# Phase 5 — Cloud starts send first

**Goal:** A start sends the changes it depends on and then starts. A cloud worker also gets the newest main.

**Outcome:** A plan change never holds a phase back, and a cloud worker starts on the first try with the newest plan and documents. A start can take longer when changes are waiting, at most 25 seconds.

**Files to touch:**
- `skills/spec/tools/crew/{publication,verify-start,worker-progress}.ts`
- `skills/spec/tools/commands/crew/send-before-start.ts` (new)
- `skills/spec/tools/commands/crew/{cloud-steps,launch-worker,crew-board,tick-selection,second-look,preview-crew}.ts`
- `skills/spec/tools/crew/{actions/launch-cloud,prepare-cloud-branch}.ts`
- `skills/spec/tools/commands/take-claim.ts`
- `skills/spec/tools/close/board.ts`
- `skills/spec/tools/plan/send-first.ts`

## Implementation guidance

Today a start refuses when a change of its spec is unsent, for workers on this Mac too, and a crew doesn't even pick the phase. Once plan changes save locally (phase 6) that would be the normal case. So this lands first. Read [Starts](../technical.md#starts).

Send the changes of this spec and of the specs it builds on, wait until GitHub has them, then go on. The same question comes up three more times before the worker runs. Those ask only about what was sent, so a change saved in between doesn't stop the start. Test that one between the claim and the cut. A change that was denied keeps today's message.

A new phase can be on the board before its file is on GitHub. The start goes on with what is known.

Merge the newest main into the worker's branch every time. The code skips it without a shared branch. A start must not fail because main moved meanwhile, nor because of a conflict it doesn't need solved: then the worker is told and solves it. That a worker really got old documents was not observed, so show it in the test first.

The overseer stays on this Mac and follows, answers and collects as today. A cloud worker gets no plugin commands.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
