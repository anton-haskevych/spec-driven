# Phase 4h preflight

## Findings that change the plan

1. Preview lives on B at 4460ca80. Keep core changes independent and integrate B through the shared branch. Its commands/crew/tick-refill.ts:98–110 still filters holds after selection.
2. crew/reservations-document.ts:50–70 prohibits duplicate slot identifiers. Keep all identifiers reserved for lookup and count only occupied executions toward the limit.
3. runtime/codex/native-crew.ts:80–94 couples terminal proof to the final answer. A missing report prevents legitimate capacity recovery. The lightweight wait poll at :135 lacks shutdown evidence.
4. runtime/claude/job-inventory.ts:49–53 discards a verified process when the job file already exists. A blocked job with no PID can still be resumable.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, simple design | Fix here | Remove machineBusy and relaunch from launch-session.ts:34. |
| Comments, classes | Inert | |
| Data, errors, boundaries | Bites | Preserve unknown jobs in sessions/agents.ts:70. |
| Tests | Fix here | Test effective headroom through admission in crew-ordinary-capacity.test.ts:40. |

## Clean architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency, circles, plain data, humble boundary, policy | Bites | Runtime supplies verified handle evidence. crew/ordinary-capacity.ts:46 decides occupancy. |
| Cohesion, coupling, discoverability | Bites | Keep reservation math in crew/reservations.ts:18. |
| Outer tests | Bites | Exercise simulated RPC in crew-native-host.test.ts:53. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| Single responsibility, inversion | Bites | Host verifies shutdown, controller verifies work in crew/background-admission.ts:120. |
| Open closed, substitution | Bites | Absent runtime observation still charges the reservation at ordinary-capacity.ts:73. |
| Interface segregation | Fix here | Remove unused launch parameters. |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language, identity, invariant, aggregate, repository | Bites | Hold the original launch key and target through retirement.ts:51. |
| Cross-project consistency | Bites | The machine lock in managed-run-capacity.ts:21 is required for the hard cap. |
| Factory, policy, context, adapter, wire, pure decision | Bites | Use typed fixtures and sessions/agents.ts:70 for host vocabulary. |
| Events, specification | Inert | |

## Amendments

1. Select eligible lanes before truncation. Launch rechecks under the machine lock. Retain all foreign rows for comparison and preserve independent assignments.
2. Use exact successful shutdown observations independently of accepted reports. Reuse verified inspection for capacity, including on cold starts. Keep partial data and changed identities charged. Never mark the active session-end capture as a stopped worker.
3. Test capacity with retained targets, uncertain attempts and matching live processes. Exercise final-slot contention through ordinary callers.

## Defaults applied

Keep existing slot IDs and allocate an unused ID even when an old target remains held. Use the existing job and reservation documents. No age-based expiry.

## Forks for you

None.
