# Phase 5 — What is left is shown by kind

**Goal:** Every view that says what is left says it by kind, code first.

**Outcome:** One look at the board, a list or a spec's status tells you what still needs building and what only needs a switch or an answer.

**Files to touch:**
- skills/spec/tools/plan/phase-stage.ts
- skills/spec/tools/board/{lanes,model,render,render-focus}.ts
- skills/spec/tools/portfolio/{rows,render}.ts
- skills/spec/tools/context/{status-table,packs}.ts
- skills/spec/tools/page/{phases,plan-rows,marks,render-card}.ts
- skills/spec/tools/ready/render.ts
- skills/spec/{status,list,resume,handoff}.md
- skills/spec/tools/board/{focus,card-rows}.ts

## Implementation guidance

Read a fresh board after closure and complete a remaining ask by name. Keep it discoverable outside the active-spec filter without suggesting another build or including abandoned work. Test the same outstanding items in text and JSON.

Exact texts are in `design.md` → *What people see*. One function makes the "left" line; every view calls it. `status.md` spells out the table for agents without Bun and forbids extra text in it, and `resume.md` prints it as is: change them together. A lane filter with `--json` returns the whole board, so the new lane belongs in `Board` itself. Any text added to the execute pack needs room: it is near its limit.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
