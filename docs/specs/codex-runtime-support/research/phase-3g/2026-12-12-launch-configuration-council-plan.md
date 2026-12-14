# Phase 3g · Code council · 2026-12-12

Scope covers launch eligibility, scoped dispatch, recovery and scheduler accounting. Three independent Codex reviewers ran together after personal preflight and before implementation. Inputs were the capacity decision, phase, adjacent recon and preflight and the actual caller chain.

- council_capability reviewed clean architecture, adapter layers and invalidation.
- council_recovery reviewed clean code, compatibility, maintainability and send failures.
- council_coverage challenged test design, accounting and code smells.

## Verdicts and adopted changes

| Reviewer | Risk | Adopted amendment |
|---|---|---|
| Capability | C/worker-start-native.ts:56 discards effective settings | Compare actual model, effort, permission and launch source against the verified configuration. Keep tool and evidence generation with trusted authority across connections. Never reuse CLI proof for app-server. |
| Recovery | C/worker-dispatch.ts:78 forwards unarmed sends | Check exact intent before transmission and socket acceptance afterward. Check again after asynchronous controller refresh at C/crew-worker-host.ts:30. Keep accepted sends recoverable after invalidation. Test an independently encoded old record and reject hybrids. |
| Coverage | C/crew-entry-control.ts:102 includes capacity in approval | Populate five jobs and helpers before consent, test six separately, and cover the existing race. Count local executions in managedPicks and remove the recheck adjustment. Require direct parent and directory agreement, exclude conflicting work, keep checkout protection. Exercise installed start and restart with recording boundaries. |

## Not adopted

No broader inventory replacement. C/crew-registry.ts:6 remains held. The current controller's CLI proofs cannot authorize a daemon. The independent pending-request hold remains at C/worker-decision.ts:19. No user fork.
