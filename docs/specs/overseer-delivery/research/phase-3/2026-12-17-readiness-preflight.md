# Phase 3 preflight

## Findings that change the plan

- commands/crew/tick-refill.ts:77–106 submits retries even with a full roster. Separate requested launches and admissible picks. An observation never proves cleanup or obtains a lease.
- ready/build-order.ts:73 may reverse shared-file order. A release trace must follow actual readiness including shared paths, not the diagram.
- plan/revision/save.ts:59,101 hashes and compares exact inputs. Keep advisory output outside the authorized comparison and stable recovery identity.

## Clean Code
| Rule | Verdict |
|---|---|
| Names | Bites. Distinguish requests from available slots in tick-refill.ts:77 |
| Functions | Bites. Isolate selection from ports.launch at tick-refill.ts:96 |
| Comments | Inert |
| Objects | Bites. Use SpecLayout at pr/groups.ts:61 |
| Errors | Bites. Preserve ordinaryCapacity failures at crew/ordinary-capacity.ts:49 |
| Boundaries | Bites. Observe through board/load.ts:87 |
| Tests | Bites. Test tick, beyond tests/plan-priority.test.ts:27 |
| Classes | Inert |
| Simple design | Bites. Reuse ordinaryPicks at crew/ordinary-picks.ts:68 |

## Clean Architecture
| Rule | Verdict |
|---|---|
| Dependency direction | Bites. Pass values to crew/pick.ts:38 |
| Circles | Bites. Keep I/O in commands/ready.ts:29 |
| Boundaries | Bites. Project JoinedPlan via plan/state-source.ts:60 |
| Humble object | Bites. Split tick-ports.ts:24 at the read |
| Policy | Bites. Keep caps with crew/reservations.ts:18 |
| Cohesion | Bites. Put release waits beside ready/ready-set.ts:16 |
| Coupling | Bites. Avoid importing commands in crew/ordinary-picks.ts:68 |
| Discoverability | Inert |
| Test boundary | Bites. Simulate hosts per tests/ordinary-revision.ts:13 |

## SOLID
| Rule | Verdict |
|---|---|
| SRP | Bites. Agent report and launcher share only decisions at tick-refill.ts:31 |
| OCP | Bites. Reuse host inventory via crew/deps.ts:40 |
| LSP | Inert |
| ISP | Bites. Pass decision fields from TickWorld at commands/crew/tick.ts:30 |
| DIP | Bites. Inject publication results at tick-refill.ts:37 |

## Domain
| Rule | Verdict |
|---|---|
| Language | Bites. A planned release differs from deployment at ready/refs.ts:15 |
| Identity | Bites. Preserve workKey at crew/pick.ts:31 |
| Invariants | Bites. Use specBranchStartProblems at plan/ops/spec-branch.ts:56 |
| Aggregate | Bites. Respect finalPr at pr/groups.ts:78 |
| Cross-aggregate | Bites. External conditions stay unconfirmed at ready/refs.ts:15 |
| Repository | Inert |
| Factories | Bites. Reuse tests/board-factories.ts per tests/plan-priority.test.ts:19 |
| Policy | Bites. Keep preferences at board/lanes.ts:55 |
| Events | Inert |
| Context | Bites. Use sessionHost at crew/deps.ts:44 |
| Translation | Inert |
| Wire | Bites. Preserve plan/revision/save.ts:101 |
| Specification | Inert |
| Purity | Bites. No noticePlanChange from tick-ports.ts:47 |

## Amendments and defaults

Extract a shared selection decision with reasons from refill. Separate the workspace and capacity observations from locked admission. Project proposed states into the board before ranking. Use the same short answer in ready --order, creation, review and plan revision. Check release waits through actual and eligible suggested groups. Test a real command result first and extend the disposable native case. A launch spy alone misses final admission. The fast tier excludes Git tests. No forks.
