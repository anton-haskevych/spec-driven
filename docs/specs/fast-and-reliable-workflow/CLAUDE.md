---
created: 2026-12-27T19:06:17-08:00
updated: 2026-12-27T19:22:48-08:00
status: draft
area: [tools, skills]
domain: [spec-workflow, board]
scope: [bugfix, improvement]
related:
  - fast-reliable-commands: preserves command startup and lost reply handling
  - fast-spec-operations: reuses the hub and background delivery
  - one-board: preserves the plan and protects edited copies during join
  - safe-to-close: shares publication evidence and the final close verdict
  - session-identity-and-handoffs: keeps ownership through deferred release
---

# Fast and reliable parallel work

A session should be able to publish its plan on the first request even when other sessions are busy. Start with the two operations that block people today. Ship each improvement as soon as it works.

## Files

| File | Purpose |
|---|---|
| [Product brief](product-brief.md) | Scope, priorities and exclusions |
| [Design](design.md) | What agents and people see |
| [Technical plan](technical.md) | Publication, reads, coordination and recovery |
| [Progress](progress.md) | Board plan and task status |
| [PR opening](pr-opening.md) | Release order and checks |
| [Code map](code-map.md) | Implementation landmarks |
| [Ledger](ledger/INDEX.md) | Decisions and lessons |
| [Evidence](research/2026-12-27-parallel-work.md) | Observed failures and limits |
| `phases/` | One change per release |

## Relationship to code

[Project guidance](../../../AGENTS.md) and the shared tools under `skills/spec/tools/` define current behavior. Both hosts use the same implementation.
