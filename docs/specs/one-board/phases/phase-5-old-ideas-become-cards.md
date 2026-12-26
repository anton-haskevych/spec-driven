# Phase 5 — Old idea files become cards

**Goal:** Every open idea file is a card, once, with its own words.

**Outcome:** CRM's 237 old ideas and everyone else's show up as cards, without anyone moving them. Most of them land in the unranked pile.

**Files to touch:**
- skills/spec/tools/plan/board-upkeep.ts
- skills/spec/tools/cards/backlog-card.ts
- skills/spec/tools/backlog/items.ts
- skills/spec/tools/core/land-on-main.ts
- skills/spec/tools/commands/card/import.ts
- skills/spec/tools/{publish/commit-onto,record/git-history}.ts

## Implementation guidance

Prove the interruption and source comparison cases in technical.md. Exercise the scratch index in `skills/spec/tools/tests/land-on-main.git.test.ts` once for real removal and archive in a single commit.

Extend phase 3's upkeep after phase 1's integration. Match the backlog origin and prove the source version before archiving. Cover a colon in the title, masked numbers, competing destinations and a prior import. Leave documents that link to old paths untouched.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
