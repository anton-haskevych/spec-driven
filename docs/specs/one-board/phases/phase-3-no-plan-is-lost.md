# Phase 3 — Old specs move to the board without losing a plan

**Goal:** Specs in files move to the board by themselves, and a plan the board can't hold stays where it is.

**Outcome:** Old specs show up on the board with their progress, and an old plan can't be wiped by moving it any more. In CRM that protects at least 6 open specs.

**Files to touch:**
- skills/spec/tools/plan/{join,tidy,board-upkeep (new),upgrade-send}.ts
- skills/spec/tools/commands/join.ts
- skills/spec/tools/core/land-on-main.ts
- skills/spec/{SKILL,legacy-layout}.md

## Implementation guidance

Task 1 is a live bug: do it first, it may ship alone. Then the upkeep: `join` stays the way one spec moves, and the upkeep plans many with the same `planJoin`, one record batch and one commit on main instead of one per spec. It must not touch a spec somebody works on. Run its choice once, read only, on a copy of CRM's record and main, and read the list by eye before the PR.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
