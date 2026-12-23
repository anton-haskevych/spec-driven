# Code map for shipping completed phases

Use the phase entries for full edit lists. These are the decision points shared across phases. Keep host identity and Git calls in their adapters. Extract only the decisions touched by this change from the large crew, refill and continuation functions. Use typed inputs and small fixtures for the rules, with ordinary caller tests for publication, races and recovery.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/plan/delivery-history.ts` | Decides what a PR carried and which phases a merge proves. Extended for repeated releases | 1, 3 |
| `skills/spec/tools/plan/merge-proof.ts` | Git evidence, the write onto the phases, and which merges a waiting phase still owes | 1, 3 |
| `skills/spec/tools/plan/docs/delivery-doc.ts` | `delivery` on a PR document and `merges` on a phase | 1, 3 |
| `skills/spec/tools/plan/docs/release-checks.ts` | When a spec moves to the merge-wait layout | 1 |
| `skills/spec/tools/ready/board-graph.ts` | The start check: refuses only a loop another ship-alone choice avoids | 1 |
| `skills/spec/tools/crew/release-check.ts` | Loop and release follow-up lines a tick prints | 1, 4 |
| `skills/spec/tools/crew/plan-inspection.ts` | What the overseer last read of each phase, and which picks wait for a new reading | 1, 4 |
| `skills/spec/tools/commands/crew/direct.ts` | The overseer's own writes, including plan corrections before the start | 1, 4 |
| `skills/spec/tools/plan/revision/approvals.ts` | When a pending approval may follow its check | 1 |
| `skills/spec/tools/plan/ops/edit-guards.ts` | What a single phase command refuses | 1 |
| `skills/spec/tools/ready/release-graph.ts` | The one graph over completion, merge, deployment and shared files, across readable specs | 1 |
| `skills/spec/tools/ready/independent-groups.ts` | Which groups must ship alone, for the order display, previews and start | 1 |
| `skills/spec/tools/crew/rules/release-contents.ts` | What a candidate contains and what blocks it, as a plain function | 2 |
| `skills/spec/tools/crew/rules/delivery-hold.ts` | Who may start or push during a release, as a plain function | 4 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/ready/delivery.ts` | Words the first loop, wait or pending approval from `release-graph.ts` | [Release proof](ledger/decision-release-evidence.md) |
| `skills/spec/tools/plan/revision/save.ts` | Reconcile the same scoped correction | [Replay](ledger/gotcha-delayed-completions.md) |
| `skills/spec/tools/crew/managed-tick-picks.ts` | Carry parked dependencies through admission | [Replay](ledger/gotcha-delayed-completions.md) |
| `skills/spec/tools/commands/crew/tick.ts` | Close-out, delivery and refill can share a tick | [Release proof](ledger/decision-release-evidence.md) |
| `skills/spec/tools/crew/settle-launch.ts` | Save what a closed worker contributed, without holding its slot | [Hub](ledger/decision-fit-the-hub.md) |
| `skills/spec/tools/plan/pr-sync.ts` | Handle sightings without crediting untouched lanes | [Release proof](ledger/decision-release-evidence.md) |
| `skills/spec/tools/plan/ops/continue-branch.ts` | Archive membership and reset unfinished lanes | [Release proof](ledger/decision-release-evidence.md) |
| `skills/spec/tools/commands/crew/continue.ts` | Verify main and publish the next destination | [Publication](ledger/principle-protect-publication.md) |
| `skills/spec/tools/commands/claim.ts` | Ordinary admission can publish the checkout | [Publication](ledger/principle-protect-publication.md) |
| `skills/spec/tools/publish/merge-back.ts` | Protect integration before and after publishing docs | [Publication](ledger/principle-protect-publication.md) |
| `skills/spec/tools/pr/actions/open.ts` | Guard checkout push, create and promotion | [Publication](ledger/principle-protect-publication.md) |

## External references

- [Review and evidence](reviews/2026-12-20-release-boundaries.md)
