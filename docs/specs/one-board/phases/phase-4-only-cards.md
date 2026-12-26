# Phase 4 — Only cards, and one pile for unranked ones

**Goal:** People and agents see cards only, and unranked ones are folded away.

**Outcome:** There is one word for a piece of work: a card. Cards nobody has ranked wait in one folded pile instead of filling the board.

**Files to touch:**
- skills/spec/tools/cards/{card-doc,list}.ts, skills/spec/tools/commands/card/flags.ts
- skills/spec/tools/context/request.ts
- skills/spec/tools/context/overview.ts (workflow-context)
- skills/spec/references/{layout,tools/board}.md, README.md and workflow parity assignments
- skills/spec/tools/runtime/{package/contents,package/candidate,codex/entry}.ts
- skills/spec/tools/commands/{card,card/list}.ts and cards/backlog-card.ts
- skills/spec/tools/commands/list.ts, skills/spec/tools/portfolio/
- skills/spec/tools/page/{model,plan-rows,render-plan,render-card}.ts
- skills/spec/tools/board/render.ts
- skills/spec/tools/cards/cover.ts, cards/plans.ts and board/{model,lanes}.ts
- skills/spec/{card (was idea),SKILL,prep,list,create,handoff}.md
- skills/spec-card/ (new), skills/spec-idea/

## Implementation guidance

Follow the full card through classification, grouping and search as in technical.md. Verify that prep reuses a folded card and finds it after linking. Keep the original file accessible during migration.

Keep the legacy value readable. Use asked for new captures and imports. Preserve existing promises, the capture eligibility rules and the Overview format. Land the guide resolver, alias and parity tests together. Include skill-close-wiring and verify that both aliases resolve to the real guide. Keep the overdue adjustment local to card views.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
