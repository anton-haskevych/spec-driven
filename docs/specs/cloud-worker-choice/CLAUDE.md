---
created: 2026-12-25T20:50:13-08:00
updated: 2026-12-25T22:44:25-08:00
status: draft
area: [tools, sub-commands, tests]
domain: [spec-workflow, runtime-integration]
scope: [feature, refactor, bugfix]
related:
  - cloud-workers: supplies branch reports, local ownership and the existing Claude Cloud integration
  - dead-workers-never-block: shares the rules for uncertain launches and ending work
  - fast-spec-operations: supplies the host contract and hub writer protection
  - overseer-continuity: carries the original request across overseer changes
  - workflow-context: moves crew instructions and shares recovery messages
---

# Cloud Worker Choice

Ask for cloud workers in either app. The overseer starts every eligible phase as it becomes ready. Name a provider to switch clouds or give a number to cap how many run at once. One crew manages both.

Start with the [approved brief](product-brief.md), [examples and decisions](design.md) and [host contract](technical.md).
Read the [ledger](ledger/INDEX.md) before changing anything.

## Build order

**P0 · Fix stale cloud worker branches first.** [Phase 4](phases/phase-4-prepare-the-cloud-worker-branch-before-building-its-assignment.md) owns card c28 and ships alone as PR C. It has no prerequisites. The number is its stable board ID. Start here before any provider changes.

Phase 1 waits for phase 4 to merge and for the [Codex handoff fix](../session-identity-and-handoffs/product-brief.md) in `session-identity-and-handoffs#1` to be deployed. That external wait applies only to phase 1. The rest of the identity work can continue independently.

Then continue with the provider work.

1. Refactor Claude Cloud using the existing `WorkerHost`. Prove the shared behavior through the current Claude path.
2. Only then implement Codex Cloud against that interface and run the disposable trial.
3. Enable the user's choice for one phase, then for standing requests.

The board order is **4 → 1 → 1a → 2 → 3**. The [architecture decision](ledger/decision-one-cloud-lifecycle.md) explains which code belongs to both clouds.

## Files

| File | Purpose |
|---|---|
| [Progress](progress.md) | Board plan and task ownership |
| [4 · P0 branch preparation](phases/phase-4-prepare-the-cloud-worker-branch-before-building-its-assignment.md) | First release, including retry of a withdrawn launch |
| [1 · Claude first](phases/phase-1-cloud-hosts.md) | Shared behavior, recovery fixes and contract tests |
| [1a · Codex](phases/phase-1a-implement-codex-cloud-against-the-shared-host.md) | Second implementation of the same contract and disposable trial |
| [2 · One phase](phases/phase-2-one-phase.md) | First release with targeted launches, moves and handoff |
| [3 · Refills](phases/phase-3-keep-workers-busy.md) | Standing requests, recovery and takeover |
| [PR opening](pr-opening.md) | Release order and checks |
| [Code map](code-map.md) | Files confirmed during implementation |
| [Research](research/) | Routing, provider evidence and test fixtures |
| [Independent review](reviews/2026-12-25-shared-cloud-lifecycle.md) | Caller evidence, decisions and applied corrections |

## Relationship to code

This is the intended behavior. See [project guidance](../../../AGENTS.md), [worker hosts](../../../skills/spec/tools/runtime/worker-host.ts) and the [crew guide](../../../skills/spec/oversee-crew.md) for current behavior. Product setup stays in each project.
