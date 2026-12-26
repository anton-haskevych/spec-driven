---
created: 2026-12-25T13:43:17-08:00
updated: 2026-12-26T00:58:51-08:00
status: draft
area: [tools, skills, docs]
domain: [spec-lifecycle, board]
scope: [feature, improvement]
related:
  - one-board: removes idea files, so only cards need a kind here
  - goal-paths: will show the reason for a wait and rank by goal, and reuses the reason stored here
  - dead-workers-never-block: also changes which phase a crew picks
  - overseer-delivery: also changes the board's lanes
  - workflow-context: moved plan templates and specialist prompts to references
  - cloud-workers: shares the refresh that reads remote branches
  - fast-reliable-crews: preserves PR delivery and hold checks at crew completion
  - safe-to-close: shares the GitHub adapter and distinguishes failed reads
  - ship-completed-phases: owns merge coverage across releases
---

# Work Kinds Spec

Every phase and card says what kind of work it is, finished work marks itself live, and what is left is shown by kind.

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent from prep |
| `design.md` | The five kinds, decisions, what people see |
| `technical.md` | Fields, rules, where they live, older versions |
| `progress.md` | Stub: the plan is on the board |
| `pr-opening.md` | PR split and pre-PR checks |
| `code-map.md` | Load-bearing files |
| `phases/` | One file per phase |
| `ledger/INDEX.md` | Learnings, scan first |
| `research/` | Recon snapshots from prep |

## Relationship to code

This spec is a design document, not a mirror of the code. For how things work today see `AGENTS.md`,
`skills/spec/SKILL.md` and `skills/spec/tools/`.
