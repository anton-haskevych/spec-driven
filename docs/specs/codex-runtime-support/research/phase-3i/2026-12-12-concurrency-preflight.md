# Personal preflight · concurrent reservations

## Findings that change the plan

The three starting files omit approval reconstruction and durable worker identity. A sibling write changes the file identity in runtime/codex/worker-dispatch.ts:147–191 even when the original handle remains unchanged. Replaying the current sibling list cannot recreate the approval in crew-confirmation.ts:47–75,104. An occupied slot also routes before a fresh scheduling decision in joined-selection.ts:75–84. The Git tripwire in tests/real-git/tripwire.ts:5–12 excludes Git suites and cannot verify native isolation.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, comments | Bites | Extract reservation continuity beside crew/reservations.ts:47. Explain replacement hazards. |
| Data and errors | Bites | Keep typed Result refusals from reservations.ts:95. |
| Boundaries and tests | Bites | Start red at tests/crew-joined-start-git.ts:120 via the registered command. |
| Classes, simple design | Bites | Preserve JoinedCrew at joined-crew.ts:38 and its ports. |

## Clean architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependencies and layers | Bites | Shared capacity stays in crew/managed-run-capacity.ts:17. Native receipts stay in runtime/codex. |
| Boundary data, humble objects and tests | Bites | Record only external observations as in tests/crew-joined-ports.ts:35. |
| Cohesion, coupling, discoverability | Bites | Keep reservation identity independent of controller selection in crew/reservations.ts:66. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Separate scheduler accounting from registry attribution at crew-registry-capacity.ts:117. |
| OCP | Bites | Leave native babysitter execution to 3l per crew-worker.ts:41. |
| LSP | Bites | Preserve single-worker receipt behavior at worker-restart.ts:37. |
| ISP, DIP | Bites | Use the existing observation port in crew-registry-read.ts:113. |

## Domain model

| Rule | Verdict | Consequence |
|---|---|---|
| Language, values, entities, invariants | Bites | Same slot does not imply same worker. Match the full handle in crew/worker-ownership.ts. |
| Aggregate, repository and cross-run policy | Bites | Keep the existing lock order in managed-run-capacity.ts:17–45. |
| Factory, policy and assertions | Bites | Use targetKey from reservations-document.ts:14 and reject aliasing checkouts. |
| Events | Inert | |
| Context, wire format, adapters | Bites | Keep the reservation document decoder at reservations-document.ts:73 and record additional local evidence separately. |

## Amendments

1. Use configured execute capacity and independent, freshly confirmed passes. Match recovery to the original confirmation and exact dispatch. Require complete independent attribution for sibling mutations. Preserve the separate single-reply trial.
2. Carry the prior physical instance only for unchanged rows through verified reservation CAS transitions. Retain the original approval set for reconstruction. Refuse missing or inconsistent evidence and preserve the archive gap hold.
3. Apply separate per-run babysitter admission on the existing background path. Keep the machine ceiling execute-only. Race actual ticks, verify pause, rotation, unknown outcomes and lost replies, then exercise two worktrees and restart through runCodexCommand. Test same-byte replacement and sibling drift.

Defaults applied are one new approval per additional worker and unchanged per-run babysitter limits. No human forks.
