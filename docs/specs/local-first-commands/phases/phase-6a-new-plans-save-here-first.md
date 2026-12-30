---
needs: []
needs-merged: [6]
pr: I
why: {"6":"The saved change, its delivery and the one place for each kind"}
work: code
code: true
---

# Phase 6a — New plans save here first

**Goal:** A new plan and a session's document are saved in the hub and delivered in the background.

**Outcome:** Writing a new plan to the board answers in about a second. Cards still take a moment, because their number has to be unique.

**Files to touch:**
- `skills/spec/tools/commands/{plan,session}.ts`
- `skills/spec/tools/record/`
- `skills/spec/tools/sync/send.ts`

## Implementation guidance

Both still write to GitHub while the caller waits. Use the saved change and the one place for each kind from phase 6.

One reason against it is recorded: a new plan was never queued, so that nobody builds on one that didn't arrive. A start sends first since phase 5, so that is covered for whoever starts from here. Nobody else sees the plan before it arrives.

`card add` stays as it is.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
