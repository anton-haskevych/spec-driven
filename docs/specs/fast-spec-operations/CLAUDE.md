---
created: 2026-12-20T22:50:26-08:00
updated: 2026-12-22T16:24:44-08:00
status: draft
area: [tools, sub-commands, tests]
domain: [spec-workflow, runtime-integration]
scope: [improvement, refactor, bugfix]
needs: [ship-completed-phases]
related:
  - overseer-continuity: replaces an overseer and reads the crew run this spec moves into the hub in phase 5
  - codex-runtime-support: owns most of the unused Codex code, its phase 6 plans the same retirement
  - overseers-never-stall: finished, its phase 5 kept crews in the app that started them, phase 2b lifts that
  - overseer-delivery: finished, shares the crew files phases 2 and 5 change
  - dead-workers-never-block: finished, its liveness rule is the one phase 2 keeps
  - fast-tests: this spec deletes many of the slow tests its phase 9 lists
---

# Fast, Reliable Spec Operations Spec

One central hub per machine holds the live work. Every session uses it, and one sync per project keeps it in step with the team through Git.

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent, approved by Anton |
| `design.md` | How it behaves, daily workflows, decisions, edge cases |
| `technical.md` | Hub schema, contracts, sync, adapter, simulator, cutover |
| `progress.md` | Stub. The plan is on the board |
| `pr-opening.md` | Release split and checks |
| `code-map.md` | Load-bearing files |
| `phases/` | One entry per phase |
| `ledger/INDEX.md` | Learnings, scan first |
| `research/` | Two code waves, the workflows and the hub research |

## Relationship to code

This is a design document. Current behavior is in the code and in `AGENTS.md`.
