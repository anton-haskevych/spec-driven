---
created: 2026-12-25T20:50:13-08:00
updated: 2026-12-25T21:13:47-08:00
status: draft
area: [tools, sub-commands, tests]
domain: [spec-workflow, runtime-integration]
scope: [feature, bugfix]
related:
  - cloud-workers: supplies branch reports, local ownership and the existing Claude Cloud integration
  - dead-workers-never-block: shares the rules for uncertain launches and ending work
  - fast-spec-operations: supplies the host contract and hub writer protection
  - overseer-continuity: carries the original request across overseer changes
  - workflow-context: moves crew instructions and shares recovery messages
---

# Cloud Worker Choice

Ask for cloud workers in either app. Name the other provider only when you want to switch. One crew manages both.

Start with the [approved brief](product-brief.md), [examples and decisions](design.md) and [host contract](technical.md).
Read the [ledger](ledger/INDEX.md) before changing anything.

## Files

| File | Purpose |
|---|---|
| [Progress](progress.md) | Board plan and task ownership |
| [1 · Hosts](phases/phase-1-cloud-hosts.md) | Shared interface and disposable Codex assignment |
| [2 · One phase](phases/phase-2-one-phase.md) | First release with targeted launches, moves and handoff |
| [3 · Refills](phases/phase-3-keep-workers-busy.md) | Standing requests, recovery and takeover |
| [PR opening](pr-opening.md) | Release order and checks |
| [Code map](code-map.md) | Files confirmed during implementation |
| [Research](research/) | Routing, provider evidence and test fixtures |

## Relationship to code

This is the intended behavior. See [project guidance](../../../AGENTS.md), [worker hosts](../../../skills/spec/tools/runtime/worker-host.ts) and the [crew guide](../../../skills/spec/oversee-crew.md) for current behavior. Product setup stays in each project.
