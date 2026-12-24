---
code: false
---

# Phase 6a — The plugin builds its own next phases in the cloud

**Goal:** the plugin is tried on itself: one phase with the released command first, then two more phases of this repo side by side.

**Outcome:** the plugin was tried on itself, one phase and then several at once, so you know that it works and what it costs from your weekly limit before a crew does it by itself.

**Files to touch:**
- none; results go to `research/phase-6a/`

## Implementation guidance

This is ordinary use, not a test day. Take ready code phases of other specs in this repo, on Anton's word. Write down cost, time, memory and
every surprise. Each surprise becomes a lesson or a fix. Read the weekly limit right before and after a phase, with nothing else to compare
it to than the crews that ran meanwhile, and say so.

Phases 3, 4, 5 and 7 were sent to the cloud by hand (`research/phase-3/`, `phase-4/`, `phase-7/`). They don't count here: 6a is about the
released commands.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
