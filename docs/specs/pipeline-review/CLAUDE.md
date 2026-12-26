---
created: 2026-12-25T13:47:29-08:00
updated: 2026-12-25T18:45:28-08:00
status: draft
area: [skills, tools, docs]
domain: [board, spec-lifecycle]
scope: [feature]
related:
  - work-kinds: gives the five kinds and the live rule it reports with
  - one-board: brings all work into cards first
  - goal-paths: may later rank by goal
---

# Pipeline Review Spec

A review on request that compares what was said to customers with what works, then puts the whole board in order.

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
