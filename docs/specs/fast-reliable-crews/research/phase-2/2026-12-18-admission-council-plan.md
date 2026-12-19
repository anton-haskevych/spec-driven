# Phase 2 council on the plan (2026-12-18)

Scope covers ordinary edit overlap, launch preparation and recovery. The architecture reviewer owns maintainability and dependency direction, the recovery reviewer owns state boundaries and layering, and the test reviewer owns clean code and test smells. All three independently reviewed the phase, recon, preflight and callers.

## Verdicts

| Question | Architecture | Recovery | Tests |
|---|---|---|---|
| What hurts? | Duplicate parsing | Cancellation blocked by its own marker | Synthetic admission hiding an actual failure |
| What changes? | Share overlap decisions | Persist native identity before turn | Pause a real record retry |
| Main risk | Replaying other writes | Losing the thread after a send | Repairing the wrong receipt |

## Adopted

| Change | Evidence |
|---|---|
| Use parsed targets, preserve exclusion for replay and migration, and compare in both directions. | commands/phase/set.ts:12 and record/outbox.ts:55–70 |
| Check the actual edited document and sibling reservations across both barriers. | tests/write-notice.test.ts:41 and tests/crew-pickup.test.ts:54 |
| Separate dead marker reconciliation from cancellation and verified retirement. | workspaces/coordination.ts:53 and crew/background-admission.ts:118 |
| Persist thread identity before turn send and confirm original input on recovery. Reject duplicate IDs. | runtime/codex/native-crew.ts:189 and crew/ordinary-picks.ts:43 |

## Not adopted, and why

No conflicting recommendations. No scope forks.
