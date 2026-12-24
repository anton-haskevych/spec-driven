---
gate: design
---

# Phase 3 — What a cloud worker is told

**Goal:** a cloud worker gets a brief it can follow alone, and reports in the agreed notes.

**Outcome:** cloud workers know what to build, how to report and when to ask, so you don't have to explain it.

**Files to touch:**
- skills/spec/tools/crew/cloud-brief.ts (new), from context/phase-block.ts and context/ledger-block.ts
- knip.jsonc: it waits for its caller in phase 4
- skills/spec/execute.md, skills/spec/SKILL.md
- skills/spec/oversee-crew.md

## Implementation guidance

**Starts after CRM `team-cloud-setup` phase 3**, which the board can't see: task 3.1 is a gate for it. That trial uses the brief and
notes of `technical.md` by hand. Fold in what went wrong there before writing the renderer: which notes the worker forgot, which branch
it could push, what it lacked, whether it can read its own session id.

The worker does what needs judgement: before `done` it merges the shared branch, runs the gates, and commits lessons and hand-off.

It needs nothing from phase 2: the notes are agreed in `technical.md`, so both can be built at the same time.

The parts of the brief exist in `context/`; `crew/brief.ts` holds none of them.

Three instructions are wrong for a cloud worker today and one section must override them by name: claiming, `phase park`, and
ticking files by hand without Bun.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
