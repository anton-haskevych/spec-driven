# Phase 5 — Old idea files become cards

**Goal:** Every open idea file is a card, once, with its own words.

**Outcome:** CRM's 237 old ideas and everyone else's show up as cards, without anyone moving them. Most of them land in the unranked pile.

**Files to touch:**
- skills/spec/tools/plan/board-upkeep.ts
- skills/spec/tools/cards/backlog-card.ts
- skills/spec/tools/backlog/items.ts
- skills/spec/tools/core/land-on-main.ts

## Implementation guidance

A second kind of move in phase 3's upkeep. Repeats are found by the source `card import` already writes, so files imported before are only archived. The real cases to test with are in the research: a colon in the title, a long number, a name already in `_closed/`, a file that already is a card. Don't rewrite the documents that link to idea files.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
