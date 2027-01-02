---
created: 2026-12-31T21:13:55-08:00
updated: 2027-01-01T18:54:31-08:00
status: draft
area: [tools, tests]
domain: [spec-workflow]
scope: [improvement, refactor]
related:
  - local-first-commands: built the hub and the one background sync. This spec gives its background check a memory of what Git said
  - fast-spec-operations: built the sender, whose turn is the model for starting one process
  - ship-completed-phases: owns what counts as proof of a merge. This spec changes when it is asked, not what it says
  - work-kinds: owns what counts as released
---

# Work Follows Changes Spec

What Git said once and can't change is kept. Whether a phase shipped is worked out from it in memory, when something moved.

## Requested deliverables

- "how do we solve it once and for all and gain a 100x improvement for it?" Shown on a board of real size, with nothing changed, with one spec changed and with a backlog.
- "how do you prevent it from happening again?" Checks that fail before a release brings the cost back.
- Retries and caches are looked at as possible cover-ups: "Sometimes it's just a cover-up for a bad design in the first place."
- "check the symptoms first, and then [...] understand which layer of the system is responsible for that issue", with a trace "from the entry point to the output point". Done in [research](research/2026-12-31-wave-3-which-layer-is-sick.md).

## Files

| File | Purpose |
|------|---------|
| `product-brief.md` | Business intent, confirmed by Anton |
| `seed.md` | Where the spec came from. Its queue of marks was replaced, see `design.md` |
| `design.md` | The sick layer, the rule, how it runs, decisions |
| `technical.md` | Git's answers and which may be kept, what starts a check, limits, versions |
| `progress.md` | Stub. The plan is on the board |
| `pr-opening.md` | Release order and checks |
| `code-map.md` | Load-bearing files |
| `phases/` | One file per phase |
| `ledger/INDEX.md` | Learnings, scan first |
| `reviews/` | The review that led to facts over conclusions |
| `research/` | Four snapshots. Start with wave 3 |

## Relationship to code

This is a design document. Current behavior is in the code and in `AGENTS.md`.
