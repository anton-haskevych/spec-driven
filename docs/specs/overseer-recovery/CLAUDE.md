---
created: 2026-12-27T18:39:03-08:00
updated: 2026-12-28T00:55:26-08:00
status: draft
area: [skills, tools, sub-commands]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, improvement]
related:
  - ship-completed-phases: Reuse its merge evidence, continuation and release ownership.
  - overseers-never-stall: Keep the coordinator responsible for ordinary scheduling.
  - fast-spec-operations: Observe the existing sender and the published board.
  - overseer-delivery: Try recovery before revising the plan.
  - fast-reliable-crews: Preserve assignment, handoff and takeover rules.
  - cloud-workers: Reconcile work a worker has already pushed.
  - cloud-worker-choice: Keep the requested provider and worker limits.
  - workflow-context: Align the instructions the overseer reads on both hosts.
---

# Overseer recovery

One request should carry the crew through an ordinary interruption. The first test is a worker whose completion reaches the shared board after the overseer tries to continue.

## Work order

1. [Recover a delayed handoff](phases/phase-1-recover-handoff.md). The overseer follows the pending update to a verified result and keeps independent work moving.
2. [Resume before regrouping](phases/phase-2-resume-before-regrouping.md). Use that same recovery path as soon as the crew sees work left after a merge. Replay the original sequence without a second request.

## Files

| Read | For |
| --- | --- |
| [Brief](product-brief.md) and [design](design.md) | Agreed outcome, user experience and limits |
| [Technical plan](technical.md) | Decisions, callers and verification |
| [Progress](progress.md) and [PR opening](pr-opening.md) | Board tasks, dependencies and checks |
| [Caller map](research/2026-12-27-wave-1-recovery.md) and [fixtures](research/2026-12-27-craft-crew.md) | Evidence and test setup |
| [Code map](code-map.md) and [ledger](ledger/INDEX.md) | Implementation references and lessons |

## Relationship to code

This is a proposed change. Start with [repository guidance](../../../AGENTS.md), the [overseer guide](../../../skills/spec/oversee-crew.md) and [named crew procedure](../../../skills/spec/references/crew/one-spec.md). The board owns task status. A review, implementation and release each follow their usual workflow.
