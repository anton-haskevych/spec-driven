# Phase 2 — Cards and ideas say their kind

**Goal:** A card or idea is design, code or setup, visible in every plugin version.

**Outcome:** You can tell from a card whether it needs building, designing or only setting up. The "No coding" tag is no longer needed.

**Files to touch:**
- skills/spec/tools/cards/work-tag.ts (new)
- skills/spec/tools/cards/{plans,list,intents,backlog-card}.ts
- skills/spec/tools/backlog/items.ts
- skills/spec/tools/doctor/backlog-item.ts
- skills/spec/idea.md

## Implementation guidance

Reserved tags, not a card field: an unknown field makes the card vanish for older versions and `cards/spec-card.ts` may then make a second one. A card without its own kind takes those of its open covering phases. A question, a message or a check stays no card, as `idea.md` says today; the refusal points there. Don't touch CRM's existing "No coding" tags: the review spec sorts those cards.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
