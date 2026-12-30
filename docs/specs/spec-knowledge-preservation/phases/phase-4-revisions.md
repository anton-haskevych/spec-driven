---
work: code
code: true
---

# Phase 4 · Keep decisions current through revisions and handoff

**Goal:** When a plan changes, its reasons change with it.

**Outcome:** After a plan changes, the next worker sees the current decision, its reason and the evidence it replaced.

**Files to touch** (relative to `skills/spec/`)

- `references/plan-changes.md`, `update.md`, and `handoff.md` only if its question has to move to be shared

## Implementation guidance

**Moved to [phase 2](phase-2-reasoning.md) on 2026-12-30.** Anton wanted these small changes to ship together in PR #216.

This is a small prompt change. In a real spec a benchmark was moved ahead of other work. The new order reached the plan, but the reasons behind the benchmark were added only after Anton asked. `handoff.md` already asks what you know that a fresh agent won't. A planning session often ends without a handoff, so nobody asks it there.

Say three things where a plan is changed. The reasons, limits and inputs go along when work moves, splits, merges or changes direction, and what no longer holds is taken out. A changed decision stands in the phase with its reason and what it replaced, also when no task changes. Handoff's question is asked after every plan change. Link to the existing question instead of writing it twice.

**Left out:** labels and their collisions between specs, protection of tasks, new notices to running workers, tests of queued or stale edits.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
