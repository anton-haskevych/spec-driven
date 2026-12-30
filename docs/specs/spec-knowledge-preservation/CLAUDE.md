---
created: 2026-12-29T19:15:25-08:00
updated: 2026-12-29T23:56:48-08:00
status: draft
area: [skills, tools]
domain: [spec-workflow, runtime-integration]
scope: [improvement, bugfix]
related:
  - workflow-procedures: Share the entry points for planning, review and worker delivery.
  - workflow-context: Keep irrelevant instructions out of the working context.
  - work-kinds: Preserve the difference between a decision, an implementation and a check.
  - faster-execute-context: Extend existing phase selection and recovery.
  - local-first-commands: Save board changes here first. The coverage check travels with them.
  - cloud-workers: Deliver the same material facts to workers without local plugin access.
  - session-identity-and-handoffs: Preserve ownership and live handoffs when a plan changes.
---

# Preserve what a fresh worker needs to know

A competent agent starting with the spec and its normal assignment should be able to explain the problem, reproduce the reasoning, question its assumptions and make an informed decision. A fresh worker should never need the originating chat to find a constraint that would change the work.

## Requested deliverables

- [D1] Keep the original requested results through planning and revision, including explicitly requested comparisons.
- [D2] Preserve the evidence, constraints, alternatives and reasoning that could change a phase's implementation or decision.
- [D3] Have an existing independent specialist assess every phase from the incoming worker's perspective.
- [D4] Keep current decisions and their history through revisions, execution and handoff.
- [D5] Deliver the applicable knowledge through ordinary manual, resumed, assigned and cloud work.

## Files

| File | Purpose |
|---|---|
| [Design](design.md) | Incident, intended experience and tradeoffs |
| [Technical plan](technical.md) | Sources, live callers, compatibility and fresh-worker exercise |
| [Progress](progress.md) | Board plan and task status |
| [Phase guides](phases/) | One independently useful change per release |
| [PR opening](pr-opening.md) | Order, shared files, ownership and checks |
| [Code map](code-map.md) | Implementation landmarks |
| [Ledger](ledger/INDEX.md) | Durable lessons |

## Relationship to code

See [repository guidance](../../../AGENTS.md) for current architecture. This plan uses the existing documents, review panel, approval points and entry paths on Claude Code and Codex. It adds no mandatory artifact or user step. The [coordination plan](pr-opening.md) identifies shared files and the published workflow procedures.
