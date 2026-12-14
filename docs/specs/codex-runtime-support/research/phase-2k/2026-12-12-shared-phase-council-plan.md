# Phase 2k code council · 2026-12-12

Scope is a private paired pickup through one approved joined update. The principal engineer reviewed layers, architecture and maintenance. The distributed systems reviewer covered ownership and approval lifetime. The test reviewer covered clean code, smells and observable failures. Three independent read-only Codex reviews ran together after the adjacent recon and preflight. No reviewer ran tests, edited or delegated.

## Verdicts

| Question | Layers | Authority | Test reliability |
|---|---|---|---|
| What hurts | Main and checkout can differ | Approval can expire during write | Pure Red cannot count discovery |
| Amendment | Separate status from pickup pin | Recheck inside lease | Check state and actual sends |
| Biggest risk | Earlier bootstrap | Replacing intent | A completed task masking stale approval |

## Adopted

| Change | Checked evidence and reason |
|---|---|
| Replace peer coverage in a positive plan fixture. Assert locked tree independently. Also count reads on holds. | commands/managed-pickup-plan.ts:52–64 sees an already loaded snapshot. writer-project.ts:155–161 checks participation. |
| Bind exact mode, actor, generation, original turn, request and confirmation. Check main and branch separately. Refuse outstanding intent. | commands/managed-status.ts:67–83 can render main. managed-entry-intent.ts:95–107 allows replacement for the same phase. |
| Verify no orientation state or refs after Stage A or stale reply. Use a fresh direct execution. | managed-entry.ts:128–134 persists intent and plan history. |
| Use the real board writer and preserve paired scope, base and authorization. Recheck current evidence on leased reads and refresh. | paired-board.ts:88–105 authorizes before managedBoard takes the lease. cycle-readers.ts:130–175 guards the paired observations. |
| Change only the turn before success. Verify stored actor, claim, note, queue and sends. | active-capture.ts:386–396 binds the question turn. native-update.ts:166–225 also rejects completed tasks. |

## Not adopted, and why

No conflicting opinions. Keep the native bootstrap, installed marker migration and test registry as explicit integration holds. Never infer installed safety from a pure refusal or a fixture. No forks.
