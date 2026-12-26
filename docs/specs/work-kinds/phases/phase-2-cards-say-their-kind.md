# Phase 2 — Cards say their kind

**Goal:** A card is design, code or setup, visible in every plugin version.

**Outcome:** You can tell from a card whether it needs building, designing or only setting up. The "No coding" tag is no longer needed.

**Files to touch:**
- skills/spec/tools/cards/work-tag.ts (new)
- skills/spec/tools/cards/{plans,list,intents,tags,load}.ts and commands/card/{add,edit,tag,list}.ts
- skills/spec/idea.md

## Implementation guidance

Exercise ordinary tags, import, mixed edits and delayed sends. Preserve unrelated tag edits and version conflicts. Read back work-only and conflicting cards via the actual text and JSON list. Reuse the tag planner where it represents the whole edit.

Use reserved tags because an unknown field makes the card vanish for older versions and `cards/spec-card.ts` may then make a second one. A card without its own kind takes those of its open covering phases. A question, a message or a check stays no card, as `idea.md` says today; the refusal points there. Idea files get no kind: `one-board` turns them into cards. Don't touch CRM's existing "No coding" tags: the review spec sorts those cards.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
