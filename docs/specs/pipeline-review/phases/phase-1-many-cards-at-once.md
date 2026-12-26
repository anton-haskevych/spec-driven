# Phase 1 — Change many cards at once

**Goal:** A list of card changes is checked, shown and applied in one go.

**Outcome:** Re-ranking or cleaning up hundreds of cards takes one step, and you never end up with more than five P0s or two cards for the same thing.

**Files to touch:**
- skills/spec/tools/cards/revise-rules.ts (new)
- skills/spec/tools/cards/plans.ts
- skills/spec/tools/commands/card/revise.ts (new), skills/spec/tools/commands/card.ts
- skills/spec/SKILL.md → Tools → Cards

## Implementation guidance

`plan revise` shows the shape: a file, a preview, the same file applied. `cards/load.ts` shows a large batch. Reuse the single-card plans for each change so their rules stay in one place. A card changed by someone else meanwhile is skipped and named, never overwritten.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
