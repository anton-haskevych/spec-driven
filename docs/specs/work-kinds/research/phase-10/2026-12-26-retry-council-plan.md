# Phase 10 persona council on the plan (2026-12-26)

Scope covers the simulator interval between a claim push and local placement.
The crew architecture reviewer traced layers and responsibility across the command.
The concurrency reviewer checked ownership, stale callbacks and maintainability.
The property testing reviewer checked observability, fixture clarity and guard coverage.
All three read the source, recon and preflight independently.

## Verdicts

| Decision | Architecture | Concurrency | Property testing |
|---|---|---|---|
| Delayed placement | Request owns snapshot | Bind claim SHA too | Check at both pauses |
| Fresh request | Enter first, then assess the current worker | Recheck ownership before a swap | Reject foreign claims before editing a row |
| Host activity | Remember pending phase | Keep the replacement visible | Exercise actual finish and edit events |

## Adopted

| Change | Evidence |
|---|---|
| Keep the original lease, entrant and row comparison on the job. Mark successful placements claimed. | All three, commands/crew/phase-places.ts:31-70. |
| Resolve the pending phase for both act and takeClaim. Separate loss of a claim from displacement of a worker. Preserve the duplicate and handover guards. | All three, tests/simulator/events.ts:106-130, checks.ts:23-38 and cloud-events.ts:169-180. |
| Check the current phase owner before mutating a row. Reuse local host readings and liveness, enter and enterInstead. Explicit takeover must allow the observed claim during preflight. | Property testing and architecture, crew/rules/entering.ts:26-36 and commands/crew/phase-places.ts:137-141. |
| Pin refusal, pending edits and sessions before settlement, then exercise fresh recovery, repetition and a stale callback. | Concurrency and property testing, tests/simulator/calm.ts:50-60. |

## Not adopted, and why

Keeping the old worker identity across requests would strand the claimant. In disposable crewInHub instances I called takeCommand with placesInHub, a fakeRemote and a deferred claimed callback. Changing the running row's moveToCloud field caused the delayed callback to refuse. Replacing the original with a running unclaimed session between enter and the push also caused refusal. In each case a new command reported the phase already owned, replaced the current row and marked the new row claimed. Repeating that command left a single started row. This resolves the stale expectation at tests/simulator/carrying.test.ts:125-139.
