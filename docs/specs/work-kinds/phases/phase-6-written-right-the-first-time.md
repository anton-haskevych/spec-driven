# Phase 6 — Plans are written with one kind per phase

**Goal:** Agents write phases of one kind with real waits, and review corrects what slips through.

**Outcome:** New plans keep building, setting up and asking apart, without "watch it for a week" phases. Review corrects a wrong kind without asking you.

**Files to touch:**
- skills/spec/{SKILL,create,update,review,execute,archetypes,babysit}.md
- skills/spec/references/{layout,templates,specialists,plan-changes,writing,worker,tools/plans}.md
- skills/spec/tools/{context/packs,context/phase-block,doctor/phase-gates,doctor/task-phases,plan/revision/view}.ts
- skills/spec/tools/tests/{skill-wiring,workflow-parity,context-command,plan-apply,phase-gates,task-phases,crew-plan-repair}.test.ts

## Implementation guidance

Use the reference files introduced by workflow-context. Put the rule in layout, examples in templates, and the integration architect’s questions in specialists. Keep review.md responsible for applying corrections. When moving an open design gate, verify the code waits for the design, the question follows its task and approval has not been granted by the move. Never erase an approval to retire a check.

Three places, in this order of weight: create and update (write it right), the refusals from phase 1, and review. In review it is part of the integration architect's brief plus the synthesizer's corrections, not a sixth reviewer: is the kind right, is it one kind, does the code really take something from what it waits for. Settle the contradictions from the wave 1 recon: an approval goes into a design or setup phase, never into a code phase; a release check is a phase only when a later phase needs its answer, else the babysitter looks once after the merge. When only the release has to wait, the wait belongs on the setup phase that releases, not on the code. Cut old sentences as you add new ones: these files are long.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
