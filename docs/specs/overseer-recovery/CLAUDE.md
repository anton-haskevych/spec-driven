---
created: 2026-12-27T18:39:03-08:00
updated: 2026-12-28T18:24:24-08:00
status: draft
area: [skills, tools, sub-commands]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, improvement, refactor]
related:
  - fast-and-reliable-workflow: Complete the review and coordination paths beyond named publication.
  - ship-completed-phases: Reuse its merge evidence, continuation and release ownership.
  - overseers-never-stall: Keep the coordinator responsible for ordinary scheduling.
  - fast-spec-operations: Observe the existing sender and the published board.
  - overseer-delivery: Try recovery before revising the plan.
  - fast-reliable-crews: Preserve assignment, handoff and takeover rules.
  - cloud-workers: Reconcile work a worker has already pushed.
  - cloud-worker-choice: Keep the requested provider and worker limits.
  - workflow-context: Align the instructions the overseer reads on both hosts.
---

# Overseer recovery and reliable parallel work

One request should carry a review or crew through ordinary concurrent changes, interruptions and lost replies. Keep independent work moving, protect real conflicts and make each decision easy to find in the code. Card c37 and the existing spec name cover the full effort.

## Requested deliverables

- [D1] Separate domain invariants, business workflows, storage and presentation. Remove superseded implementations and break the plan import cycle.
- [D2] Finish reviews and plan corrections under concurrent changes, with stable replay identity and protection for competing work.
- [D3] Give every caller consistent project facts, explicit freshness and safe revision publication from an existing checkout.
- [D4] Enforce dependency direction, pure rules, public module APIs and restricted infrastructure access through Bun and TypeScript.
- [D5] Run lint after each agent edit and prevent architectural regressions in normal verification and CI.
- [D6] Keep preview and observation free of launch capabilities, unnecessary loading and side effects.
- [D7] Use one readiness decision with explicit evidence for completion, merge, deployment, ownership and approvals.
- [D8] Isolate workspace failures and safely resume interrupted launches on the chosen provider.
- [D9] Collect progress once and deliver independent destinations concurrently for five workers on two dependent specs.
- [D10] Recover from lost replies and competing writes without duplicating effects, overlooking holds or requiring a rescue prompt.
- [D11] Use independent observations in the simulator and prove behavior through real callers in every increment.
- [D12] Keep both hosts and private Git repositories working without new services, user commands or parallel implementations.

## Work order

1. [Recover a delayed handoff](phases/phase-1-recover-handoff.md). The overseer follows the pending update to a verified result and keeps independent work moving.
2. [Resume before regrouping](phases/phase-2-resume-before-regrouping.md). Use that same recovery path as soon as the crew sees work left after a merge. Replay the original sequence without a second request.
3. [Revise only the work that changed](phases/phase-3-revise-only-the-work-that-changed.md).
4. [Read one coherent project state](phases/phase-4-read-one-coherent-project-state.md).
5. [Enforce module boundaries on every edit](phases/phase-5-enforce-module-boundaries-on-every-edit.md).
6. [Separate observation from execution](phases/phase-6-separate-observation-from-execution.md).
7. [Start only with the required evidence](phases/phase-7-start-only-with-the-required-evidence.md).
8. [Isolate workspace and launch failures](phases/phase-8-isolate-workspace-and-launch-failures.md).
9. [Schedule independent deliveries concurrently](phases/phase-9-schedule-independent-deliveries-concurrently.md).
10. [Reconcile uncertain operations once](phases/phase-10-reconcile-uncertain-operations-once.md).
11. [Retire obsolete paths and enforce ownership](phases/phase-11-retire-obsolete-paths-and-enforce-ownership.md).

Numbers preserve the history. The board determines eligibility and groups. Give early priority to review corrections, coherent state and the original delayed handoff. Apply simulator and architecture checks in the release that changes each behavior. Joined phase headers retain historical values. Use live board waits and the [delivery layout](pr-opening.md#spec-state) for current ordering.

## Files

| Read | For |
| --- | --- |
| [Brief](product-brief.md) and [design](design.md) | Agreed outcome, user experience and limits |
| [Technical plan](technical.md) | Decisions, callers and verification |
| [Architecture](architecture.md) | Decision owners, removal plan, all seven enforcement commitments and acceptance cases |
| [Investigation](research/2026-12-28-wave-2-coordination.md) | Operational evidence, code graph, isolated failures and council conclusions |
| [Progress](progress.md) and [PR opening](pr-opening.md) | Board tasks, dependencies and checks |
| [Caller map](research/2026-12-27-wave-1-recovery.md) and [fixtures](research/2026-12-27-craft-crew.md) | Evidence and test setup |
| [Code map](code-map.md) and [ledger](ledger/INDEX.md) | Implementation references and lessons |

## Relationship to code

This is a proposed change. Start with [repository guidance](../../../AGENTS.md), the [overseer guide](../../../skills/spec/oversee-crew.md) and [named crew procedure](../../../skills/spec/references/crew/one-spec.md). The board owns task status. A review, implementation and release each follow their usual workflow.
