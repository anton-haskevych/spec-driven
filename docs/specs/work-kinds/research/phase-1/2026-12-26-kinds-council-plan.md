# Phase 1 council on work kinds (2026-12-26)

Scope covers authoring and preserving obligations across files, the board and queued edits.

* Storage reviewer traced migration and sender recovery across versions.
* Graph designer checked maintainability of wait resolution and reason ownership.
* Architecture reviewer checked both import paths, layer boundaries and tests for approval moves.

Inputs were the preflight, craft recon, phase and technical design. Read-only opinions.

## Verdicts

| Question | Storage | Graph | Architecture |
|---|---|---|---|
| Which rule governs? | Proof per task | Final resolved edges | Gate identity plus kind |
| Missing boundary | Old settlement | Local dry run | Import from tree |

## Adopted

| Change | Evidence |
|---|---|
| Compare task identity on edit and replay, keep incompatible ticks for correction, test with the base sender | record/next-group.ts:65 and sync/send.ts:95 discard ordinary refusals. Test two hubs. A new command alone cannot recover yesterday's evidence. |
| Use separate commands for new fields and dependent evidence | record/next-group.ts:69 can send a later accepted tick past an unknown command. record/unsent.ts:60 can put an unknown command to sleep. |
| Check final graphs at save and preview including incoming ranges, reconcile reason collisions before deduplication | plan/record-plan.ts:30 has one spec, commands/join.ts:113 sees the board, plan/revision/save.ts:95 repeats preview, plan/docs/spec-plan.ts:45 uses literal ids. |
| Compare phase and task approvals in both joins. Check each moved gate and reverse paths | plan/join-from-tree.ts:30, plan/entry-tasks.ts:28, plan/revision/approvals.ts:20, plan/ops/edit-guards.ts:13. Case folding alone loses the gate distinction. |

## Not adopted

A hub-wide writer floor for ordinary labels would block unrelated work (hub/change.ts:242). Prefer scoped commands. Preserve distinct meanings of legacy proof and a queued commit at their respective boundaries (plan/docs/task-evidence.ts:3 and plan/ops/tick.ts:40).

## Forks

Verify old settlement against the pinned sources. If it deletes the only copy, coordinate a recovery-first rollout before enabling protected conversions.
