# Phase 2 — Every open spec has an open card

**Goal:** No open spec is without an open card.

**Outcome:** Everything being worked on can be found on the board as a card. Closing a card too early no longer hides the work.

**Files to touch:**
- skills/spec/tools/cards/{spec-card,plans,close,cover}.ts
- skills/spec/tools/doctor/cards.ts
- skills/spec/prep.md

## Implementation guidance

Start with the pure `missingSpecCards`. A done card doesn't stand for open work. Do the replacement in the same batch as the close, so there is never a moment without a card. Prep specs count too: prep adds a card today only because its text says so.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
