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

Three rules, each checked by a machine: only named files ask Git whether something merged, the plan of a board write asks neither Git nor the network, and a change to the rules of proof raises their number. Existing foreground callers get an exact entry with a reason, as `lint/exceptions.json` does it today, and the numbers only go down.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Ten production files use `gitMergeEvidence` or define it today. Most answer one question for a command that a person waits for. They stay and are named.
- Anton doesn't want restrictions without a case. Each of these three has one: 2026-12-31.
- The measurement is read-only and runs once. It is no new gate.
