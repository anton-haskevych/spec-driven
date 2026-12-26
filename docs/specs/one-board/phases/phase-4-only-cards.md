# Phase 4 — Only cards, and one pile for unranked ones

**Goal:** People and agents see cards only, and unranked ones are folded away.

**Outcome:** There is one word for a piece of work: a card. Cards nobody has ranked wait in one folded pile instead of filling the board.

**Files to touch:**
- skills/spec/tools/cards/{card-doc,list}.ts, skills/spec/tools/commands/card/flags.ts
- skills/spec/tools/context/request.ts
- skills/spec/tools/commands/list.ts, skills/spec/tools/portfolio/
- skills/spec/tools/page/{model,plan-rows,render-plan,render-card}.ts
- skills/spec/tools/board/render.ts
- skills/spec/tools/core/schedule.ts
- skills/spec/{card (was idea),SKILL,prep,list,create,handoff}.md
- skills/spec-card/ (new), skills/spec-idea/

## Implementation guidance

Keep the stored value readable and never write it. `idea.md`'s *What is a card* is the best text on this; it becomes the start of `card.md`. A new sub-command also needs its alias folder and a parity row, and the row goes in with the last commit before the PR. `skill-close-wiring.test.ts:50` pins text in `idea.md`.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
