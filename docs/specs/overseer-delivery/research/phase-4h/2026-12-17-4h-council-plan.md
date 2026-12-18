# Phase 4h capacity council

Scope covers ordinary scheduling, host shutdown evidence and admission under contention.
The concurrency engineer reviewed failure recovery and clean architecture.
The lifecycle engineer reviewed host layers and maintainability.
The test designer reviewed smells, clean code and observable regressions.
Inputs were the phase, recon, preflight and their cited callers.

## Verdicts

| Question | Concurrency | Lifecycle | Test design |
|---|---|---|---|
| Main risk | Charging retained IDs | Missing cross-host reads | Fake success permits seven |
| Change | Keep full snapshot | Match exact handle | Use real placement boundary |
| Failure to prevent | Resumption without admission | Lightweight poll mistaken for shutdown | Missing report hides active helper |

## Adopted

| Amendment | Evidence |
|---|---|
| Test a stale tick roster against five and six real admissions, using a busy placement and checking cancellation. Drop request recorder. | tests/crew-tick-fast.ts:35 always grants launch |
| Count occupancy independently of held slot IDs, keep all receipts in membership comparison, keep slow probes outside the lock. | crew/managed-run-capacity.ts:35 and crew/retirement.ts:51 |
| Split final report from verified shutdown. Check active helper, terminal worker without report, replacement and retained target. Supply the same read to independent and cross-host callers. | runtime/codex/native-crew.ts:80 and runtime/codex/ordinary-work.ts:117 |
| Keep potentially resumable blocked work charged. Preserve contradictory process evidence and explicitly assert terminal failure. | crew/pickup.ts:29 and tests/crew-ordinary-capacity.test.ts:89 |

No scope changes or unresolved forks.
