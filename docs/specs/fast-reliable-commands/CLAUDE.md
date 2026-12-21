---
created: 2026-12-20T14:56:17-08:00
updated: 2026-12-20T17:14:20-08:00
status: draft
area: [tools, sub-commands]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, improvement]
related:
  - live-board: Preserve frozen field checks when validating joined specs together.
  - spec-loop-automation: Preserve shared runner behavior outside bounded discovery.
  - fast-reliable-crews: Reuse previous command measurements and live ownership rules.
  - overseer-delivery: Reuse scoped worker context and readiness checks.
  - codex-runtime-support: Verify installed entry and both host workflows.
  - overseers-never-stall: Capacity waits have a different cause and owner.
  - fast-tests: Keep timing measurements separate from the test cost budget.
  - safe-to-close: Preserve the existing publication verdict.
  - ship-completed-phases: Its interrupted planning command is the first regression case.
---

# Fast, reliable commands

Make publishing a plan faster and keep agents working through recoverable timeouts. Preserve the normal commands, current permissions and both hosts. The board owns all five phases, their tasks and card c7. Independent review comes before execution.

## Delivery order

Start [1](phases/phase-1-publish-faster.md) first. With a second slot, start [3](phases/phase-3-worker-recovery.md) alongside it. Phase 2 follows 1. Under board plan v2, phases 4 and 5 can proceed together after the shared authoring changes in 1 and 2. Phase 4 owns batch validation and doctor guidance. Phase 5 owns local progress, status and list guidance. Group E integrates last. If a hold blocks one, keep independent work moving. A busy machine changes the start time, never the plan.

| Phase | Group | Outcome |
|---|---|---|
| [1 · Publish faster](phases/phase-1-publish-faster.md) | A | Remove avoidable preflight work and identify the stage that stalled. |
| [2 · Reconcile publication](phases/phase-2-reconcile-publication.md) | B | Confirm accepted writes after a lost reply without sending again. |
| [3 · Recover worker messages](phases/phase-3-worker-recovery.md) | C | Keep a stalled thread from stopping unrelated work or receiving duplicate instructions. |
| [4 · Check files together](phases/phase-4-batch-validation.md) | D | Validate one edit set in a single command with a result for every file. |
| [5 · Read local progress](phases/phase-5-local-progress.md) | E | Report local progress accurately even when remote services are unavailable. |

Each group can ship separately. For a fresh named crew use the [PR layout](pr-opening.md) before the first tick. Verify the actual layout on resume. There is no required deployment between phases.

## Files

- [Approved brief](product-brief.md), [design and decisions](design.md), [technical contract](technical.md)
- [Progress](progress.md), [release checks](pr-opening.md), [code map](code-map.md), [ledger](ledger/INDEX.md)
- [Seed](seed.md), [original measurements](research/2026-12-20-wave-0-command-waterfall.md), [caller traces](research/2026-12-20-wave-1-real-commands.md), [fault replays](research/2026-12-20-wave-2-safe-recovery.md), [reuse and fixtures](research/2026-12-20-craft-command-families.md)

## Relationship to code

Recheck the current [Codex entry](../../../skills/spec/tools/codex.ts), [Claude entry](../../../skills/spec/tools/spec.ts), [project gates](../_playbook/gates.md) and actual selected package. The research pins historical behavior. Leave incident owners in control of their workers, claims, release approvals and production actions.
