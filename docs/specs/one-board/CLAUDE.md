---
created: 2026-12-25T15:30:51-08:00
updated: 2026-12-25T18:44:16-08:00
status: draft
area: [tools, skills, docs]
domain: [board, spec-lifecycle]
scope: [refactor, improvement, bugfix]
related:
  - work-kinds: gives cards their kind first; both change the same lists and page
  - pipeline-review: sorts the cards this spec brings together
  - goal-paths: will rank by goal in the same lists
---

# One Board Spec

Every piece of work is a card on one board: no separate ideas, no spec without a card, and the board is on for everyone.

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent from prep |
| `design.md` | What people see, decisions, edge cases |
| `technical.md` | Rules, formats, where they live |
| `progress.md` | Stub: the plan is on the board |
| `pr-opening.md` | PR split and pre-PR checks |
| `code-map.md` | Load-bearing files |
| `phases/` | One file per phase |
| `ledger/INDEX.md` | Learnings, scan first |
| `research/` | Recon snapshots from prep |

## Relationship to code

This spec is a design document, not a mirror of the code. For how things work today see `AGENTS.md`,
`skills/spec/SKILL.md` and `skills/spec/tools/`.
