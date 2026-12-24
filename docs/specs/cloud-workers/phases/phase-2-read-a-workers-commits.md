# Phase 2 — Tasks are ticked from a worker's commits

**Goal:** one function turns the commits of a cloud worker into ticks and a state, and a tick can name its commit.

**Outcome:** nothing you'd notice yet; it is the part that keeps a finished phase from being built a second time.

**Files to touch:**
- skills/spec/tools/crew/rules/cloud-report.ts (new), crew/read-cloud-branch.ts (new)
- knip.jsonc: both wait for their caller in phase 4a
- skills/spec/tools/plan/record-tick.ts, commands/phase/
- one real-git test

## Implementation guidance

Follow `technical.md` → *Commit notes* and *crew/rules/cloud-report.ts*. Pure first, with a table of cases, then the tick. Two cases
were tried in git and lose notes without a word: a blank line before `Co-Authored-By`, and a merge.

A tick gets the commit as input. Without it it behaves as today. The commit has to be on the phase branch already, here or on origin,
and then the push step accepts it as it is. One that is only on the cloud branch would be given back, so whoever carries it brings the
tip there first (`ledger/decision-land-the-tip-then-tick.md`).

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
