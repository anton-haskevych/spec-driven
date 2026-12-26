# Phase 4 — What deserves a place in the pipeline

**Goal:** Findings are matched to the board, stale work is settled and everything open is ranked together.

**Outcome:** You get a board that is up to date and in order, one page that shows it, and one short list of what only you can decide.

**Files to touch:**
- skills/spec/pipeline.md → Match, Settle, Rank, Page

## Implementation guidance

Steps 6 to 9. Match against closed cards and their reasons too: "done" was wrong more than once. Ranking is one pass over all open cards with the unranked pile, not card by card, because a rank only means something against the others. The page uses the host's private page tool; without one it is a file in the run folder. No questions along the way: everything for the owner is collected for the end.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
