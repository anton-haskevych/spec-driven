# Phase 4a · Code council on the plan · 2026-12-12

Scope is local recovery of an interrupted author session across a Git update and two separate decisions.

- layers, architecture maintainer, owned proper layers and clean architecture at the checkout boundary.
- evidence, Git and approval reviewer, owned long-term maintainability and changing authority.
- tests, test engineer, owned code smells, clean code and isolation.

Independent read-only Codex reviews of the adjacent recon and preflight, the phase and source. All three returned before implementation. Paths below are relative to skills/spec/tools.

## Verdicts

| Question | layers | evidence | tests |
|---|---|---|---|
| What hurts | Amend split, separate checkout query and eligibility | Amend before implementation, tracked diffs miss ignored ideas | Approve with amendments, fixture omits capture |
| What changes | Pin base and return paths | Recheck both copies and distinguish an incomplete cursor | Exercise capture, late index-only conflict, exact replay |
| What bites | Our own staged brief invalidates a live missing-file query | New competing idea after staging | False confidence from permissive entry calls |

## Adopted

| Change | Why |
|---|---|
| Select once and compare paths against the starting commit through the final recheck | layers, planning-entry-local.ts:164–175 stages first. Keep orientation out of the prompt reconstructed at author-review-plan.ts:41–47 |
| Check live open and closed ideas and original index and HEAD. Inject late conflicts | evidence and tests, tracked diffs at planning-entry-local.ts:172–174 miss ignored and original-only work |
| Require fresh history for recovery, cover earlier turns and non-null cursor, use runCaptured | tests and evidence, planning-entry-native.ts:74 and author-review-cycle.ts:70 differ from permissive tests/planning-entry-cases.ts:52–56 |
| Test replay, distinct approvals, changed brief history and stable research blobs on fresh pairs | all, planning-entry.ts:118–154 pins the saved revision and separate subjects |
| Move only focused rows into a table, retain independent fixture lifetimes | tests, pilot-workspace.git.test.ts:30–33 |

## Not adopted, and why

- Editing planning-fixture.ts (tests) is outside the file assignment. Filter its writer as the paused test did.
- Invoking reviewInvitation (tests) crosses into review. Compare exact questions after save and on replay, then use actual decision checks. Defer installed and review evidence.
- No new published authority or import from planning-spin-off.ts into planning-entry-local.ts. The reverse dependency already exists at planning-spin-off.ts:13.
