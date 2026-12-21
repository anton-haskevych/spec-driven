---
created: 2026-12-20T14:56:17-08:00
updated: 2026-12-20T19:26:33-08:00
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

**Completed on main.** All five phases and 23 tasks are done. The board holds the current status and the closure evidence for card c7. The draft field above is the snapshot from board enrollment.

## Delivery

Phases 1 and 3 ran together, followed by phase 2. Under board plan v2, phases 4 and 5 ran in parallel. Phase 4 covered batch validation and doctor guidance. Phase 5 covered local progress, status and list guidance.

| Phase | Group | Merged PR | Outcome |
|---|---|---|---|
| [1 · Publish faster](phases/phase-1-publish-faster.md) | A | [#119](https://github.com/anton-haskevych/spec-driven/pull/119) | Remove avoidable preflight work and identify the stage that stalled. |
| [2 · Reconcile publication](phases/phase-2-reconcile-publication.md) | B | [#121](https://github.com/anton-haskevych/spec-driven/pull/121) | Confirm accepted writes after a lost reply without sending again. |
| [3 · Recover worker messages](phases/phase-3-worker-recovery.md) | C | [#120](https://github.com/anton-haskevych/spec-driven/pull/120) | Keep a stalled thread from stopping unrelated work or receiving duplicate instructions. |
| [4 · Check files together](phases/phase-4-batch-validation.md) | D | [#122](https://github.com/anton-haskevych/spec-driven/pull/122) | Validate one edit set in a single command with a result for every file. |
| [5 · Read local progress](phases/phase-5-local-progress.md) | E | [#123](https://github.com/anton-haskevych/spec-driven/pull/123) | Report local progress accurately even when remote services are unavailable. |

Group E integrated the final changes. [CI passed on the final merge](https://github.com/anton-haskevych/spec-driven/actions/runs/50720493640). Plugin release, deployment and post-release verification remain separate.

## Files

- [Approved brief](product-brief.md), [design and decisions](design.md), [technical contract](technical.md)
- [Progress](progress.md), [release checks](pr-opening.md), [code map](code-map.md), [ledger](ledger/INDEX.md)
- [Seed](seed.md), [original measurements](research/2026-12-20-wave-0-command-waterfall.md), [caller traces](research/2026-12-20-wave-1-real-commands.md), [fault replays](research/2026-12-20-wave-2-safe-recovery.md), [reuse and fixtures](research/2026-12-20-craft-command-families.md)

## Relationship to code

Recheck the current [Codex entry](../../../skills/spec/tools/codex.ts), [Claude entry](../../../skills/spec/tools/spec.ts), [project gates](../_playbook/gates.md) and actual selected package. The research pins historical behavior. Leave incident owners in control of their workers, claims, release approvals and production actions.
