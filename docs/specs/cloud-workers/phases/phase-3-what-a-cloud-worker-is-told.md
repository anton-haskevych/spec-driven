# Phase 3 — What a cloud worker is told

**Goal:** a cloud worker gets a brief it can follow alone, and reports in the agreed notes.

**Outcome:** cloud workers know what to build, how to report and when to ask, so you don't have to explain it.

**Files to touch:**
- skills/spec/tools/crew/cloud-brief.ts (new)
- skills/spec/execute.md, skills/spec/SKILL.md
- skills/spec/oversee-crew.md

## Implementation guidance

**Starts after CRM `team-cloud-setup` phase 3.** That trial uses the brief and notes of `technical.md` by hand. Fold in what
went wrong there before writing the renderer: which notes the worker forgot, which branch it could push, what it lacked.

Three instructions are wrong for a cloud worker today and one section must override them by name: claiming, `phase park`, and
ticking files by hand without Bun.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
