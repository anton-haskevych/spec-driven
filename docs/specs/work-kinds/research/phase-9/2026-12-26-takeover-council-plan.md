# Phase 9 takeover review, 2026-12-26

The risk is a delayed simulator takeover using a newer claim or evicting another worker.

* The concurrency reviewer traced the remote and worker decisions across layers.
* The property-test reviewer looked for false passes in the reduced case and recovery.
* The fixture maintainer checked for duplicate logic and ambiguous pending state.

All three read the source before the phase, recon and preflight. Paths below start at `skills/spec/tools/`.

## Verdicts

| Question | Concurrency | Property tests | Fixtures |
| --- | --- | --- | --- |
| When to observe | Before liveness | Before either wait | Pass the captured lease to the fake |
| Who may leave | Only the saved worker | Compare by value | Share one completion path |
| What can escape the trace | A title reused by a new session | A different claim masks an unsafe retry | Refusal followed by ordinary entry |

## Adopted

| Decision | Evidence |
| --- | --- |
| Capture SHA or absence before liveness. Share the conditional push and phase update. Keep the ordinary ownership shortcut outside the takeover. | All three. `commands/take-claim.ts:49,67-71`, `tests/simulator/computer.ts:181-185,209-216` and `tests/fake-remote.ts:22-28`. |
| Notify the original session by identity. Keep the worker and pushed SHA in `halfWay`. An already completed retry leaves nothing for the delayed callback to do. | Concurrency and fixtures. Titles repeat in `tests/simulator/plan.ts:34-39`. The marker is tested by truthiness in `tests/simulator/checks.ts:33,36`. |
| Use a single guarded `finishTakeover`. Check the claim and original row, compare by value, allow ordinary entry if the original left, and stop on refusal. | All three. `commands/crew/phase-places.ts:62-70` and `crew/rules/entering.ts:26-36`. |
| Assert the waiting job and cloud owner, preserve the claim, row and title, then settle with the normal cloud checks. Test retry independently with a changed live row, a replacement and successful recovery. | Property tests and fixtures. `tests/simulator/cloud-events.ts:50-53,128,175-178`. The old seed failed on case 251 with the exact nine steps and the missing handover note. |

## Not adopted, and why

* No general change to `claimIsFree`. The ordinary path must keep the checks in `crew/rules/slots.ts:79-82`. A claim held by the replacement could make an unsafe swap look safe. Use a changed row under the same claim to isolate the worker check.
* No extra simulator module. The conditional push already has two callers with identical payloads. Sharing it within `computer.ts` leaves room for the retry logic.
