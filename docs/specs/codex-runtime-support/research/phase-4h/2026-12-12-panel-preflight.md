# Phase 4h preflight · December 12

## Findings that change the plan

1. The panel is already reachable. The highest caller is planning-request.ts:113–125, with native recording boundaries in tests/planning-review-cases.ts:16–165. Add failures there, keeping the public entry and the shared broader review contract intact.
2. review-entry.ts:145–164 compares observations only within an invocation. A later replay with no questions can substitute new prose. Even the same verdict is insufficient. Retain evidence from available batches, before advancing and while recovering.
3. review-delivery.ts:22–38 checks pairs, not order across tasks. A specialist could start before the whole council finished. Require actual order on packaged command deliveries.
4. review-bridge.ts:103–112 checks a path after the write. pickup.ts:174–187 then separately accepts a broader diff. Fail closed on the complete parent, mode, path and blob. After interruption only the same reserved reviewer can finish the exact existing commit.
5. review-entry.ts has 222 lines, tests/author-review-cycle-cases.ts 238 and tests/planning-review-cases.ts 165. Separate proof and recovery functions. The fast tier excludes Git cases by design (tests/real-git/tripwire.ts:5). Run the isolated registered case separately. No new infrastructure or altered filters.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Keep pickup and report vocabulary from review-entry.ts:30. |
| Functions | Bites | Separate comparison from persistence at review-entry.ts:154. |
| Comments | Bites | Explain the lost acknowledgement at review-bridge.ts:111. |
| Objects and values | Bites | Retain snapshots by value as in review-panel.ts:75. |
| Errors | Bites | Use blocked results at review-entry.ts:69 per house rules. |
| Boundaries | Bites | Use review-delivery.ts:13 for native event evidence. |
| Tests | Bites | Preserve real Git in planning-review-cases.ts:117. |
| Classes | Inert | |
| Simple design | Bites | Reuse committedReview at review-commit.ts:61. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependencies | Bites | Keep native evidence inside runtime/codex as in review-history.ts:48. |
| Circles | Bites | planning-review.ts:78 composes private policy and storage. |
| Boundary values | Bites | ReviewRecord at review-commit.ts:17 stays plain. |
| Humble object | Bites | planning-request.ts:113 remains transport. |
| Policy | Bites | Preserve shared review.md §§2–5, limit this writer. |
| Cohesion | Bites | Keep checks with review-entry.ts:145. |
| Coupling | Bites | Use type imports as in review-entry.ts:20. |
| Discoverability | Bites | Name evidence with the review prefix at review-commit.ts:17. |
| Tests outside | Bites | planning-review-cases.ts:18 removes test drivers. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Reviewer owns synthesis, storage owns proof at review-entry.ts:187. |
| OCP | Bites | Leave 4i publication separate from review-bridge.ts:103. |
| LSP | Inert | |
| ISP | Bites | Keep ReviewBridgePorts at review-bridge.ts:20 small. |
| DIP | Bites | Pass dependencies through planning-review.ts:78. |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Keep declared gaps per review-panel.ts:24. |
| Entity and value | Bites | Pickup at pickup-state.ts:17 binds evidence. |
| Invariants | Bites | Complete evidence before synthesis at review-bridge.ts:88. |
| Aggregate | Bites | Scope one reservation at pickup-state.ts:33. |
| Cross-aggregate | Inert | |
| Repository | Bites | Use pickupFile at pickup-state.ts:33. |
| Factories | Bites | cycleHost in tests/author-review-cycle-host.ts:114. |
| Policy | Bites | Reuse reviewer-receipts.ts:71. |
| Events | Bites | Verify native order at review-delivery.ts:22. |
| Context | Bites | Keep shared acceptance separate at review-accept.ts:21. |
| Translation | Bites | Native history decoded at review-history.ts:48. |
| Wire | Bites | No caller proof flags at planning-review-receiver.ts:24. |
| Specification | Inert | |
| Pure assertions | Bites | Test ordering independently of Git at review-delivery.ts:22. |

## Amendments

1. Add private review checkpoints, using existing exclusive files and hashes keyed to the reservation. Bind reports with IDs, turns, delivery, batches and decision evidence. Recheck before writing. Verify actual order and canonical assigned tasks. Refuse changed evidence or missing reports.
2. Require a findings-only direct child and exact bytes. Persist write evidence for interrupted acceptance. Replay the original approval, panel and decision reads, finish only the existing result. Never reset Git, relaunch, or recover an unverified file.
3. Extend registered package coverage with replacement, order, approval, interrupted finish and replay tests. Preserve recording guard and prior unchanged review.

## Defaults applied

Recovery uses the identical request in the reserved thread. No new command. Preserve uncertain writes for inspection. No forks.
