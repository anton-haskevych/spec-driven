# Phase 5 persona council on the plan (2026-12-29)

Scope covers the path from a module edit to a contributor warning and the PR gate.
The architecture reviewer traced ownership and long-term coupling across callers.
The integration reviewer examined clean code, host timeouts and installation boundaries.
The test reviewer looked for false negatives and fixture complexity.
Inputs were the adjacent recon and preflight, the phase, architecture and checkout at 92421bfe.

## Verdicts

| Question | Architecture | Integration | Tests |
| --- | --- | --- | --- |
| Is moving the constant enough? | Split planning | Protect board reads too | Check both creation paths |
| Where should checks run? | Share graph traversal | Native lint first on edits | Assert the final verification set |
| How to limit exceptions? | Extract cheap pure decisions | Count occurrences | Test duplicate and healed cases |

## Adopted

- Keep notice ordering at record/confirmed.ts:100–103. Separate cardIntentPlan from decoding (cards/intents.ts:36), openTargets from creation (spec-card.ts:47) and backlog readers from editing (backlog-card.ts:8). A graph probe confirmed the portfolio path as well as both reported imports. Exercise coverage-sender.test.ts:167 with both reload choices.
- Reuse the two scans at tests/real-git/scan.ts:43. Protect history against editors independently of cycles. Extend plan-join.test.ts:20 with a fresh task after a transfer.
- Extract completion and lane predicates from readers when that removes exempt roots. Compare exact occurrences before retiring the allowances. Keep type-only dependencies legal for pure rules.
- Use both existing project registrations, a nested checkout, explicit time and output limits and real errors before optional hints. Add always-run suites after smoke selection at scripts/phase-tests.ts:48.

## Not adopted

- Keep DocumentChange as an erased type at cards/confirmed.ts:3. It loads no record writer.
- A full graph traversal per host event would compete with the three-second deadline in both registrations. Run direct lint on edits and the transitive checks in verify.
