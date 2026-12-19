# Phase 4 recovery recon

## Seam

- Both dispatchers pass pickup through runtime/legacy-writer.ts:84–98. dispatch.ts:112 discards the reservation on claim. commands/claim.ts:76–104 and claims/remote-take.ts:46–52 discard the actual mirror SHA.
- crew/verified-handoff.ts:54–114 gathers publication and checks. crew/worker-progress.ts:62 blocks any claim. commands/crew/check.ts:33–48 shares this with tick. commands/crew/tick-retire.ts:29–57 rechecks after confirmation. crew/background-admission.ts:123–167 fences the final removal. commands/crew/tick.ts:84–143 owns control and supplies the earlier board to refill.
- runtime/codex/native-crew.ts:48–96,199–234 already verifies shutdown and saves the original input before send. crew/launch-receipt.ts:33 requires a saved session. Installed 2.95.0 lacked this save. codex.ts:32,64–68 can stop before pickup.

## Reuse

Use core/merge-tree.ts:8, publish/commit-onto.ts:9 and the scoped change inventory at publish/snapshot.ts:60. Use claims/managed-store.ts:67–89 for origin identity, claims/remote.ts:33 for the lease and claims/store.ts:46 for original bytes. Keep the existing retirement journal and reservation comparison. Extend tests/crew-incident.ts:12 and tests/crew-launch-receipt.test.ts:45.

## Test estimate

Start with bun test snapshot.git in tests/snapshot.git.test.ts:217. A separate commit containing six scoped changes plus unrelated lines should leave no publication hold. An exact diff currently reports two paths. Assert unchanged refs, missing removal and conflict cases. Extend the existing ordinary serial fixture for the real take and tick. It has 248 lines, so keep additional cases in helpers. claims-remote.git.test.ts already has 325 lines and tests managed ownership. Prefer the ordinary fixture and injected boundary faults. Never run a live host from tests.
