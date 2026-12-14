# Phase 2h code council, 2026-12-12

Scope is one approved board mutation and recovery against concurrent writers. Three simultaneous independent read-only Codex seats reviewed the adjacent recon and preflight amendments and the source. No implementation, tests or subdelegation by reviewers.

- authority, board domain architect, owned layers, clean architecture and maintainability.
- durability, distributed storage engineer, owned receipt integrity and failure behavior.
- testdesign, test engineer, owned clean code, smells and behavioral evidence.

## Verdicts

| Question | authority | durability | testdesign |
|---|---|---|---|
| What hurts | Adopt with changes. A stamp can retarget a registration. | Revise amendment 3. Reconciliation precedes runner selection. | Amend first test and recovery boundary. A fake tip cannot prove ancestry. |
| What changes | Match writer and registration. Use pinnedPlan callback and combined dependencies. Pin fetch. | Bind receipt bytes under lock, check results and allow one push. | Exercise actual outbox retirement and partial moves. |
| Main risk | Offline fetch creates a receiptless change. | Another actor's landed receipt can be retired. | Unsent work can become stranded. Prove descendant recovery. |

## Adopted

| Change | Evidence and reason |
|---|---|
| First red through flushOutbox with lost second reply and inserted oldest SHA. Expect identical file, no pushes, no retirement. Restore and retire once. | record/replay.ts:73–84 returns early. record/outbox.ts:160–166 shows the deletion consequence. |
| Require actor, generation, verified source and registration compatibility including tree and branch. Approve exact bytes including meta and stamp when creating. | sessions/stamp.ts:30–36 checks only part of the registration. commands/join.ts:114–133 supplies the card batch. |
| Use pinnedPlan callback and dependencies, refuse mixed destination and existing task texts. | commands/managed-plan-edit.ts:107–112 and runtime/codex/phase-structure-source.ts:41–75. |
| Require a live tip through commit, stop before an untracked push on a disconnected fetch. Only an uncertain push creates a pending field receipt. Never retry a refused push automatically. | record/outbox.ts:70–82 and core/land-on-ref.ts:43–68. |
| Check the sole exact queue entry under the flush lock before reconciliation, restrict proof to approved attempts and check retirement count. Separate explicit conflict marking and keeping published. Test replacement and descendant field change. | record/outbox.ts:142–196 and record/ref.ts:50–58. No synthetic replay heartbeat. |

## Not adopted, and why

- No automatic authority for receiptless legacy fields. Existing work stays visible. Require prior evidence like runtime/codex/field-request-preview.ts:41. This decision path refuses a stale or failed fetch and preserves uncertain pushes.
- Use the two-attempt test with an inserted older link from testdesign. It isolates the same missing verification as durability's longer chain. The Git proof covers an actual descendant.

No forks. The implementation scope remains the three assigned files and focused tests. Host composition, registration in shared Git tests and plan reconciliation stay separate.
