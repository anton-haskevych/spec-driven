# Phase 1 — The board is on by default

**Goal:** Every project with a shared remote uses the board unless it says no.

**Outcome:** Every project has the board from the first day, and adding a setting no longer switches it off. Older plugin versions still treat it as off until they update.

**Files to touch:**
- skills/spec/tools/playbook/settings.ts
- skills/spec/tools/plan/board-base.ts
- skills/spec/tools/doctor/settings.ts
- skills/spec/SKILL.md → Tools → Playbook

## Implementation guidance

The table in `technical.md` is the whole rule. `settings.test.ts:154-166` pins the old default: change those cases, they are the contract. Waits for phase 3's release, because with the board on `execute` joins a spec before its first change, and today that can empty an old plan.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
