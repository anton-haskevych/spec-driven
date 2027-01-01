---
created: 2026-12-31T15:45:13-08:00
updated: 2026-12-31T19:17:57-08:00
status: draft
area: [tools, skills]
domain: [spec-workflow, trees]
scope: [bugfix]
related:
  - setup-and-check-workers: gave setup and check phases a place of their own and left the other kinds on the spec's branch
  - ship-completed-phases: made the join commit and the second PR from a merged branch, which this spec uses
  - oversee-one-spec: owns the rule that only the layout decides a branch, which stays as it is
---

# Fresh Branch After Merge Spec

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent from prep |
| `design.md` | What a session sees, decisions, edge cases |
| `technical.md` | The rule, the restart, the readers, what was measured |
| `progress.md` | Stub. The plan is on the board |
| `pr-opening.md` | PR split and checks |
| `code-map.md` | Load-bearing files |
| `phases/` | One file per phase |
| `ledger/INDEX.md` | Learnings. Scan here first |
| `research/` | Recon snapshots from prep |

## Relationship to code

This spec is a *design document*, not a live mirror. For the code as it is, see `AGENTS.md` and `skills/spec/references/tools/worktrees.md`.
