# Phase 3ga code council on shared admission, 2026-12-12

Scope is cross-repository capacity, confirmed start and restart. The three independent Codex reviewers read the adjacent recon and personal preflight and the source at 04a8cca4.

- council_lease reviewed concurrency, recovery and long-term maintainability.
- council_layers reviewed domain boundaries, compatibility and clean architecture.
- council_tests reviewed caller fidelity, clean code and test smells.

## Verdicts

| Question | Concurrency | Architecture | Tests |
|---|---|---|---|
| Proceed? | Amend | Amend | Amend |
| Largest risk | Lost receipt after irreversible send | Approval reconstructed from volatile data | Mistaking lock contention for accounting |
| Proof | Displace token before commit | Restart after real foreign work | Retry both callers after lock release |

## Adopted

| Amendment | Evidence |
|---|---|
| Bind the canonical lock location and membership revision. Recheck at commit after existing control checks | crew/reservations.ts:76–90 and managed-run-capacity.ts:19–24 |
| Keep dynamic work outside stable approval. Preserve local generation, registration, source, exact target and turn | runtime/codex/crew-entry-control.ts:95–106,185–207 and worker-restart.ts:54–70 |
| Reconcile job receipts with exact run, location and session. Preserve uncertain sends and compare the original run on append | commands/crew/launch-session.ts:52–72 |
| Test the real tick, registered reader, status, lock replacement and post-race retry | tests/crew-tick-fast.ts:35 and crew-status-child.ts:119 |

## Not adopted

No conflicting recommendations or product forks. Keep the paired writer gate and all native activation checks.
