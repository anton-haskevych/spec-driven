# Phase 2 persona council on the plan (2026-12-28)

Scope covers late delivery from scheduling to placement and handoff.
Architecture reviewed the whole use case, maintainability and layers.
History reviewed credit, compatibility and clean code.
Replay reviewed scheduling failures and test quality.
Inputs were the source, phase 2 and adjacent recon and preflight. Opinions only.

## Verdicts

| Question | Architecture | History | Replay |
| --- | --- | --- | --- |
| Ownership | Approve with rechecks | Approve with explicit uncertainty | Approve with actual passes |
| First test | Check the phase itself | Include older heads | Force unreadable evidence |

## Adopted

| Change | Reason |
| --- | --- |
| Distinguish shipped, owed and unknown in delivery-history. Match default or archived heads by PR and merge. Share credit with the atomic planner, settlement and completion. Keep historical bare evidence and independent merge waits. | All reviewers, plan/pr-sync.ts:196–206, delivery-history.ts:35–47. |
| Reuse a local cut reader. Hold affected starts before placement. Preserve busy keys for independent work, recheck fresh placement and cloud preparation through dispatch, and respect the hold when reporting ended work. | Architecture and history, crew/pick.ts:43–50, crew/read-landed-work.ts:108–109 and commands/crew/cloud-steps.ts:43–61,102–115. |
| Close B after the merge before proof, with and without membership. Check original phase group, mixed bare work, unknown and retry. | All reviewers, tests/release-credit.test.ts:31–34,181–193. |
| Exercise free slots and assignment coexistence, change the base at placement, check both reads, wake once, run actual deliverPhase with a claim, then verify a single handoff. Record agent replay separately. | Replay, tests/crew-in-hub.ts:54–58 and crew/deliver-lane.ts:27–29. |

## Not adopted, and why

No new layout or coordinator. Existing continuation, picker, hearing and assignment ownership suffice. No unresolved objections.
