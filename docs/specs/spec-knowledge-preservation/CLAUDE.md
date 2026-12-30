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
  - cloud-workers: Deliver the same material facts to workers without local plugin access.
  - session-identity-and-handoffs: Preserve ownership and live handoffs when a plan changes.
---

# Preserve what a fresh worker needs to know

A competent agent starting with the spec and its normal assignment should be able to explain the problem, reproduce the reasoning, question its assumptions and make an informed decision. A fresh worker should never need the originating chat to find a constraint that would change the work.

## Requested deliverables

In Anton's words, from two chats on 2026-12-28:

- "explicitly requested technical deliverables should never get lost" (an agent had left requested work out of the phases it proposed)
- "I would have imagined it to explicitly write down stuff like that to be possible to bake the context for the workers to know what to do" (a phase lacked the technical, implementation and business reasons from the chat)

On 2026-12-30 Anton cut the check that refused plan edits, and agreed to reduce the rest to what these two need. Phases 3 and 4 ship with phase 2 in PR #216, and phase 5 is dropped. See [the decision](ledger/decision-no-guard-on-plan-edits.md).

## Files

| File | Purpose |
|---|---|
| [Design](design.md) | Incident, intended experience and tradeoffs |
| [Technical plan](technical.md) | Sources, live callers, compatibility and fresh-worker exercise |
| [Progress](progress.md) | Board plan and task status |
| [Phase guides](phases/) | What each part changes and why |
| [PR opening](pr-opening.md) | Order, shared files, ownership and checks |
| [Code map](code-map.md) | Implementation landmarks |
| [Ledger](ledger/INDEX.md) | Durable lessons |

## Relationship to code

See [repository guidance](../../../AGENTS.md) for current architecture. This plan uses the existing documents, review panel, approval points and entry paths on Claude Code and Codex. It adds no mandatory artifact or user step. The [coordination plan](pr-opening.md) identifies shared files and the published workflow procedures.
