---
work: code
code: true
---

# Phase 4 — The overseer stays with its crew

**Goal:** lead an overseer from `launch execute` back to its crew, and test the new messages on fresh agents.

**Outcome:** No surprise windows from an overseer. Risk: low.

**Files to touch:**
- skills/spec/tools/commands/launch.ts
- skills/spec/references/tools/crew.md
- scripts/ (the agent test)
- skills/spec/tools/tests/launch-command.test.ts

## Implementation guidance

When a crew refused a phase, `spec.ts launch` was the open side door. Rules are in [technical.md](../technical.md#launch). Sessions without a crew use `launch execute` every day (Next sessions, `EnterWorktree` that refuses), and nothing changes for them.

The agent test is new here, nothing like it exists in this repo. Fresh agents get one message each in an isolated copy, without the real hub, and answer with the next command. A script compares it with the expected one. Cover every message in design.md. Run it by hand, it is no part of `verify`. `spec-knowledge-preservation/ledger/gotcha-exercise-guides-in-an-isolated-copy.md` says how to isolate one.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

