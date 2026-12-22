---
created: 2026-12-21T18:50:41-08:00
updated: 2026-12-21T19:25:10-08:00
status: draft
area: [tools, sub-commands]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, refactor]
related:
  - overseer-continuity: replaces the overseer conversation and edits the same tick, phases 1 and 2 here should land first
  - ship-completed-phases: edits the same tick and needs the check that work reached the shared branch
  - overseers-never-stall: its coordinator and timers stay, this spec changes what they find
  - overseer-delivery: its rule that a blocked worker keeps its slot is narrowed here
  - fast-reliable-crews: its uncertain-assignment holds stay, its proven-dead ones now settle
  - fast-reliable-commands: its rule that a missing PID alone proves nothing is kept
  - codex-runtime-support: its rule that blocked workers keep their slot is narrowed here
  - oversee-one-spec: its close-out proof for cross-lane work moves to an explicit check
---

# Dead Workers Never Block Spec

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent, approved December 21 |
| `design.md` | Decisions, states, messages and edge cases |
| `technical.md` | Contracts, modules, order of writes, compatibility |
| `progress.md` | Stub. The plan is on the board |
| `pr-opening.md` | PR split and checks |
| `code-map.md` | Load-bearing files |
| `phases/` | One entry per phase |
| `ledger/INDEX.md` | Learnings, scan first |
| `research/` | Two recon waves, the craft wave and the architecture council |

## Relationship to code

This is a design document. Current behavior is in the code and in [the crew guide](../../../skills/spec/oversee-crew.md). Incident evidence is private, under support cases rowan and aspen (`support:<key>-20261221`), tracked on card c15.
