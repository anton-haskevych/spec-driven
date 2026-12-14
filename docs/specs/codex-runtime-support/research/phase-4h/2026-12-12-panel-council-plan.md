# Phase 4h code council · December 12

Scope covers native panel evidence and local commit recovery. Three concurrent independent read-only Codex seats reviewed the recon, preflight and live code before implementation. No project persona index.

## Verdicts

| Seat and responsibility | What hurts | Change | Main risk |
|---|---|---|---|
| council_architecture · maintainability, layers and clean architecture | Amend. planning-commit.ts:64–71 compares approved and current HEAD. | Preserve approval on the base and verify the child independently. | A valid child blocked forever. |
| council_recovery · durability and clean code | Amend. pickup-state.ts:109–116 releases the writer in finally only. | Record exact SHA before another await. Recheck before retirement. | Inferring authority from matching prose or stealing a lock. |
| council_evidence · testability and code smells | Fix then proceed. author-review-assignments.ts:89–106 allows direct text. | Require private assignment delivery and compare order on one complete history. | A specialist starts before the final council completion. |

## Adopted

| Amendment | Verification |
|---|---|
| Bind private reports individually, even at a gap. Preserve later arrival. | review-entry.ts:145–164 captures only one replay. Test changed council and specialist prose. |
| Check command delivery and actual event order, including valid overlap and changed input. | review-delivery.ts:22–38 validates each pair separately. Keep ordinary direct transport intact. |
| Use a recorded child and original plan approval. Never repeat a write after a successful commit. | review-bridge.ts:103–112 and pickup.ts:174–187 split write and finish. Exercise interruption, changed SHA, missing proof, lock, unchanged launches and spent replay through the package. |

## Not adopted, and why

No automatic recovery of a killed writer. The lock has no verified termination evidence. Shared publication, installed checks and unrelated broad acceptance remain separate. No forks.
