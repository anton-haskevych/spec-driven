---
work: code
code: true
shape: guardrail-alone
---

# Phase 8 — The old cost can't come back

**Goal:** A change that brings back a second owner, work on a clock or Git inside a retry fails before it ships.

**Outcome:** The next release can't quietly make the Mac slow again. You get the numbers from before and after.

**Files to touch:**
- lint/
- skills/spec/tools/tests/module-boundaries.test.ts
- skills/spec/tools/tests/simulator/
- AGENTS.md

## Implementation guidance

Anton asked how this is kept from happening again. The cost was never decided. It grew in reasonable steps: a full check that was safe while it was cheap, its move to the background without a turn, and a rule that made old work due at once. No test counted anything. The counts from phases 1 to 7 stay and are part of the answer. This phase adds what they can't see: new code.

Two rules, each checked by a machine: only named files ask Git whether something merged, also through `gitAncestry` or a plain `merge-base --is-ancestor`, and the plan of a board write asks neither Git nor the network. For the second a search for calls isn't enough, because Git comes in as a parameter. The type from phase 6 covers the settle. The check covers who passes evidence that asks. Existing foreground callers get an exact entry with a reason, as `lint/exceptions.json` does it today, and the numbers only go down.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Ten production files use `gitMergeEvidence` or define it today. Most answer one question for a command that a person waits for. They stay and are named.
- Anton doesn't want restrictions without a case. Both have one: 2026-12-31.
- A third rule was dropped: a change to the rules of proof without a new number. It would mostly stop harmless rewrites, and a forgotten number costs a day at most.
- The measurement runs once and is no new gate. A settle writes, and a source checkout skips the release half and has an empty hub (`sync/settle-live.ts:56`, `hub/files.ts:7`). So use the code of the installed release on a copy of the hub, with a board port that pushes nothing, and take rows and answers away only in the copy. See the release half do its work before you write a number down.
