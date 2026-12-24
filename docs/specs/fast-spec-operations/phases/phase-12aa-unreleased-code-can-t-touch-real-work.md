---
needs: [10a, 11a]
pr: G
---

# Phase 12aa — Unreleased code can't touch real work

**Goal:** Running the tools from a source checkout can't change the hub, the remote or the folders that people work with.

**Outcome:** a helper that tries a command of an unfinished version can't delete your folders any more. Low risk: installed copies behave as before.

**Files to touch** (under `skills/spec/tools/`):
- where the hub's path is decided (`hub/`), and what starts background processes
- `AGENTS.md`

## Implementation guidance

It really happened. On December 23 at 20:44 a reviewer started by a worker ran `bun spec.ts context status …` in a worktree of this branch. That opened the real hub, raised its schema and started the hourly cleanup, which removed three finished folders. The rule "never run this branch's tools in a real project" stood in notes, and the helper had not read them.

One decision in one place: is this an installed copy, or a source checkout? Installed copies live in the plugin caches of Claude and Codex. Look at how tests are kept away from the real hub today, and use the same way. A wrong answer for an installed copy would hide everybody's work, so say clearly in the output when the separate hub is used, and test both answers.

Keep it small. This is the last phase before the final PR.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
