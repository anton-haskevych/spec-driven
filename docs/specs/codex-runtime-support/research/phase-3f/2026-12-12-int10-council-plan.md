# INT10 code council · 3f · December 12

Scope is safe release after verified archive in the private scoped worker. Three independent Codex opinions on the adjacent INT10 recon and preflight, read-only and complete.

- lease_council reviewed concurrency, proper layers and clean architecture.
- receipt_council reviewed protocol identity and long-term maintainability.
- test_council reviewed regression design, smells and clean code.

## Verdicts
| Question | Lease | Receipt | Tests |
|---|---|---|---|
| Risk | Await before commit | Cached reply outlives evidence | Caught transport assertions |
| Amendment | Check at transaction write | Match full pending attempt | Observe effects outside callbacks |
| Worst failure | Miss a new turn | Release rewritten state | Negative tests pass accidentally |

## Adopted
| Decision | Verified reason |
|---|---|
| On reproduction, keep both existing checks and add one final scoped observation after refresh. Check synchronous proof at write. | crew/reservations.ts:78–88,143–147,182–187 awaits beyond the decision. Reuse reconcileWorker, compare verdict and completion. |
| Require scoped archive recovery to match saved pending state, exact request and pinned identity. | worker-dispatch.ts:175–191 memorizes first version per state. worker-trial.ts:108–113 keeps the receipt and worker-reconnect.ts:106–107 checks just pending. |
| Share confirmed fixture and assert retained row, exact attempted request and total sends outside recording transport. | crew/worker-control.ts:26–38 catches exceptions. Exercise direct and recovery late mutations, receipt replacement during final observation, unchanged recovery and persistent supersession. |

## Not adopted and why

No host types in reservation policy. No new release protocol or repeated network writes. Installed bindings, scheduling and shared registration are outside this private proof. No forks.
