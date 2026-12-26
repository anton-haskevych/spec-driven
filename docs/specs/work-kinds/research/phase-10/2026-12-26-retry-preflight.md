# Phase 10 takeover preflight

## Findings that change the plan

At the assigned base, tests/simulator/computer.ts:168-203 reuses a stale swap on every retry. In carrying.test.ts:109-151 the changed-row case retries after killing the process. Check its expected result against a new production call before retaining that expectation. fake-hosts.ts:202-209 conflates a claim and a place. checks.ts:23-38 must continue to catch competing sessions, including during that interval.

## Design against the trace

Use crew/rules/entering.ts:26-49 for admission and atomic replacement. Keep origin leases with the simulated machine, session changes with fake hosts and observations with the request. The machine is already 248 lines. Extract the placement logic to a focused fixture. The simulator's synchronous session action needs a current host observation without changing the schedule. No production dependencies on tests.

## Amendments

1. First test the nine steps through play and inspect rows, sessions and edits at the two pauses. It fails because the stale claimant starts before acquiring a place.
2. Keep the original compare and lease for the suspended request. Distinguish pending work from an admitted session. A fresh request needs the phase's current owner and current worker, plus a new admission decision. Only an actual displacement may notify the losing worker.
3. Compare takeCommand and placesInHub using a fake origin. Test an already claimed replacement, an unclaimed replacement, a changed row, a lost claim, repeated retries and stale completion. Preserve the duplicate and handover checks and run both seeds.

## Defaults applied

Keep the simulator's timing and use its existing test helpers. Keep phase 9 coverage of stale observations on the delayed callback.

## Forks for you

None identified.
