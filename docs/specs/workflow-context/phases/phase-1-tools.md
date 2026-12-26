# Phase 1 — Move the tool catalog out of the main skill

**Goal:** Extract detailed tool usage and keep each operation reachable from its callers.

**Outcome:** Every session starts with a shorter guide and can still find the right tool before acting.

**Files to touch:**
- skills/spec/SKILL.md and new skills/spec/references/tools/*.md
- skills/spec/{prep,create,execute,status}.md and other direct Tools links
- skills/spec/tools/runtime/package/candidate.ts
- skills/spec/tools/tests/{skill-wiring,workflow-parity,codex-candidate}.test.ts

## Implementation guidance

Inventory the Tools section topic by topic. Group related operations, such as worktrees and claims, board and cards, plan writers, sessions, PRs and publication. Preserve warnings at the decision point. Keep a stable Tools index so old topic references resolve while callers gain direct links. Leave launch wording and session responsibilities to B.

Check relative anchors and commands inside extracted Markdown. Existing parity checks scan top-level Markdown, so include the new reference paths. Required assets need explicit missing-file coverage. Measure the reduction and demonstrate that a status read and an ordinary review avoid unrelated reference files.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
