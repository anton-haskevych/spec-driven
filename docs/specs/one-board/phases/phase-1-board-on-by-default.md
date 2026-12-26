# Phase 1 — The board is on by default

**Goal:** Every project with a shared remote uses the board unless it says no.

**Outcome:** Every project has the board from the first day, and adding a setting no longer switches it off. Older plugin versions still treat it as off until they update.

**Files to touch:**
- skills/spec/tools/playbook/settings.ts
- skills/spec/tools/plan/board-base.ts
- skills/spec/tools/plan/board-upkeep.ts
- skills/spec/tools/doctor/settings.ts
- skills/spec/SKILL.md → Tools → Playbook

## Implementation guidance

This phase integrates the phase 2 coverage check into phase 3's upkeep as part of PR B. Exercise a prep folder, a previously joined spec and a file plan that stays put. Check that each uncovered open spec gains one card after the switch, including on a project already using the board.

Use the table in technical.md. Extend settings.test.ts beyond parsing. Exercise loadSettings and publishedSettings with matching inputs, a stub runner, a nested project, a linked tree, opt-outs, explicit on, malformed settings, existing file plans and no origin. Verify a stale checkout cannot authorize a move.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
