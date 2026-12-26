# Phase 3 — Old specs move to the board without losing a plan

**Goal:** Specs in files move to the board by themselves, and a plan the board can't hold stays where it is.

**Outcome:** Old specs show up on the board with their progress, and an old plan can't be wiped by moving it any more. In CRM that protects at least 6 open specs.

**Files to touch:**
- skills/spec/tools/plan/{join,tidy,board-upkeep (new),upgrade-send}.ts
- skills/spec/tools/commands/join.ts
- skills/spec/tools/commands/{join-tidy,plan,crew/spec-branch}.ts
- skills/spec/tools/plan/{join-copies,tidy-holders,land-banner}.ts
- skills/spec/tools/{mainline/committed-files,plan/revision/history,commands/record-export,plan/export}.ts
- skills/spec/tools/{dispatch,record/confirmed,record/event-rules}.ts and pack/list notice delivery
- skills/spec/tools/core/land-on-main.ts
- skills/spec/{SKILL,legacy-layout}.md

## Implementation guidance

Use the recovery, history, worktree and reporting cases in technical.md. Include both sides of an intentional export. If a new background entry is needed, include it in package validation and knip.jsonc.

Do 3.1 first. Prove the mixed-plan and late-edit cases in technical.md through join and tidy, with unchanged files and record on refusal. Share the planner with individual join, crew enrollment and plan apply. Upkeep batches eligible moves and leaves active work alone. PR A must run without phases 1 and 2. Verify its choices once on a read-only copy of CRM's record and main before the PR.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
