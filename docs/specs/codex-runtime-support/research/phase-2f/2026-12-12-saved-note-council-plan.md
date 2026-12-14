# Phase 2f code council · 2026-12-12

Scope covers durable note proof, owner and plan checks, progress preservation and isolated Git verification.
Three independent read-only Codex reviewers launched together after preflight. No implementation delegated.

- receipt_review reviewed durability, replay integrity and code smells.
- boundary_review covered dependency direction, layers and long-term maintainability.
- fixture_review covered clean code, fixture safety and regression quality.

Inputs were the phase, adjacent recon and preflight, assigned source and ecca87a4 reference.

## Verdicts

| Question | receipt_review | boundary_review | fixture_review |
|---|---|---|---|
| Verdict | Approve with safeguards | Approve with changes | Approve with test correction |
| Risk | Save can refresh stale stamp | Optional version could fail open | Ineligible baseline could hide stale test |
| Change | Check every snapshot and exact intent | Explicit registered lookup, validate prior handoff | Use real layout and separate save and tick commits |
| Primary failure | Invented progress from copied evidence | Empty predecessor passes object check | Fetch can move refs even if final snapshots match |

## Adopted

| Change | Evidence and reason |
|---|---|
| Require a writer version in registeredHandoffNote, preserving ordinary readers | sessions/session-doc.ts:28 permits absence. sessions/stamp.ts:52–63 may refresh an earlier stale version |
| Read exact parent, save and each subsequent step, validating stamps and decoded notes | runtime/codex/shared-handoff-scope.ts:94–101 checks only that prior handoff is an object. plan/docs/phase-doc.ts:137–152 validates its contents |
| Require explicit unchanged result and reconstruct the historical wire order independently in tests | record/replay.ts:55–84 also returns a truthy failure |
| Preserve already approved tasks. Accept later unique evidenced non-gate task closures only when locally verifiable | plan/ops/tick.ts:81–93 copies evidence. runtime/codex/tick-recovery.ts:133–156 checks gates, evidence and publication separately. Refuse uncertain later code progress |
| Return savedCommit and boardTip separately. Preserve strict pending head and board equality | native-joined-handoff.ts:110–113 controls reconciliation. A stored lookup cannot grant publication |
| Require positive answered control and stale/missing stamp red. Use a read-only Git command recorder, actual trailer, restored answer negative and two reads after progress | record/ref.ts:74–102 can mutate tracking refs on fetch. A snapshot comparison alone misses this |

## Not adopted, and why

No reviewer requested a wider scope. All agreed on refusal of clear. No safe replacement path exists after deletion. Shared writer support and publication remain separate. No forks.
