---
created: 2026-12-30T02:03:09-08:00
updated: 2026-12-30T03:04:09-08:00
status: draft
area: [tools, skills]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, refactor]
related:
  - fast-reliable-commands: its phase 2 added the notes that this spec removes
  - local-first-commands: same direction for the board and claims, leaves document saves alone
  - fast-and-reliable-workflow: owns the queue for main, phase 3 changes what it holds
  - safe-to-close: owns conflict fixes, phase 7 keeps its decision to settle them on main
  - oversee-one-spec: owns crew lanes, phase 6 changes how their documents leave
  - overseer-recovery: added the exact commit to worker starts, phase 1 takes it out
---

# Saves and Starts Never Get Stuck Spec

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent from prep |
| `design.md` | How a save works, what agents read, decisions |
| `technical.md` | Contracts, rules per ref, data, files |
| `progress.md` | Index of the phases. The plan is on the board |
| `pr-opening.md` | PR split and checks |
| `code-map.md` | Load-bearing files |
| `phases/` | One file per phase |
| `ledger/INDEX.md` | Lessons, scan here first |
| `research/` | What was found and tried, with the probes |
| `reviews/` | Dated reviews, never edited |

## Relationship to code

This is a design document. Current behavior is in the code and in `AGENTS.md`.
