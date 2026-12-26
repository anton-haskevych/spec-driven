# Phase 5 persona council on the plan (2026-12-25)

Scope is shared session display with partial coverage and unchanged launch decisions.
The architecture reviewer covered layer ownership and long-term maintenance.
The board UX maintainer covered clean code and visible claims, conflicts and uncertainty.
The reliability engineer covered identity, failure handling, code smells and regression tests.
Inputs were the source, phase 5, technical contract, recon and preflight. Opinions only.

## Verdicts

| Question | Architecture | Board UX | Reliability |
| --- | --- | --- | --- |
| Shared runtime display | Proceed | Proceed | Proceed |
| First test | Add scoped restoration | Include ordinary lane warning | Assert the specific unrelated row |
| Main risk | Preview equality | Hidden holders | False activity |

## Adopted

| Change | Reason |
| --- | --- |
| 5.1 Use an explicit clock, scoped match, foreign collision, boundary age and claim in the first test. Preserve partial scans. | All three. Factory defaults are off-clock, and claims/snapshot-status.ts:21 sees a global snapshot. |
| 5.2 Show holder beside tree in flight, label holdings separately from liveness and keep reports visible without a focus lane. | Architecture and UX. board/render.ts:59, board/person-work.ts:45 and board/focus.ts:69 discard or blur facts. |
| 5.2 Enrich hub display only. Group matches in the view, preserve exact origin assignment rows, test both versions. | Architecture and reliability. plan/revision/save.ts:63–67,109–112 hashes and checks all preview fields. |
| 5.3 Keep conflicts and paths on display rows even with another reason. Show the warning in ordinary lane text, distinguish no known overlap. | UX. board/render.ts:38,88 and graph/overlap.ts:20–23. Keep crew coordination unchanged per commands/crew/start-check.ts:155–165. |
| 5.4 Route crew display and both page builds through configured command readers. Use the same scoped evidence. Check a busy worker, a separate report and two distinct card covers, including detail chips. | All three. page/cards.ts:22–24 currently selects an entire spec, page/render-card.ts:65 hides other reports. Preserve answer and assignment rules. |

## Not adopted, and why

No conflicting recommendations. Scheduling and the published claim judge retain their own inputs.
