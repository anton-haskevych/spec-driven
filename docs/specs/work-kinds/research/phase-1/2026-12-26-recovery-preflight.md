# Findings that change the plan

- At 584250f1, commands/phase/split.ts:18 dispatches to the selected writer. phases/split.ts:80 and plan/ops/split.ts:46 select fields by hand. First regression in split.test.ts:63 reloads 7b and expects the kind, gate and reason. The file template currently receives none.
- At e836a937, plan/ops/change.ts:48 protects proof changes at write time, but plan/ops/tick.ts:47 must still check a queued tick against the current task. At 93c3d22c sync/send.ts:95 loses a refused tick. Phase 8 now owns the recovery release. A cannot retrofit an offline computer.
- pr-opening.md:10 still leaves layout allocation open. A takes 7, B must rebase onto the next available layout. Main also added one-board join rehearsal and release policy details. Keep those edits.

## Caller trace and ownership

Reuse the original kinds preflight and council traces for the two writers, revision preview, join and replay. Keep compatibility in record/layout, evidence rules in plan, graph checks in ready and settlement in sync. The phase owns the label, the task owns proof. Compare actual saved documents and independent queues. The architecture test cannot detect loss of data. Export inventory via ripgrep (ast-grep outline unavailable). Recovered TypeScript files fit below 250 lines, plan-revision.test.ts reaches 249.

## Amendments

1. Reconstruct only reviewed text changes in dependency order from the pinned handoff. Keep main and check provenance and ancestry at handoff.
2. Reproduce base and recovery-only settlement using isolated fake origins and hubs. Preserve the independent phase 8 behavior and its simulator case.
3. Exercise both splits, strict authoring, existing join order, final waits, redirects, approvals and delayed ticks through callers. Update the rollout guidance.

## Defaults applied

Use root Bun fixtures and leave the live board and deployment policy alone.

## Forks

The overseer settled rollout order. No approval is pending.
