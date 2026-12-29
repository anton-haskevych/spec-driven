# Phase 9 scheduling council, 2026-12-29

Scope covers admission through integration, claim release and restart.
The architecture reviewer followed blocking calls across layers and checked maintainability.
The Git recovery reviewer checked containment, failure handling and clarity of state transitions.
The simulator reviewer checked domain decisions, fixture assumptions and blind assertions.
Inputs were the adjacent preflight and recon, the phase and the callers. All reviewers read only.

## Verdicts

| Question | Architecture | Recovery | Simulator |
| --- | --- | --- | --- |
| Can independent starts progress? | Isolate Git and consume completions | Preserve turns | Model simultaneous pending calls |
| What proves completion? | Keep one settlement path | Pin tips through deletion | Count real effects |
| What could the first test miss? | Selection fetches | Cleanup race | Zero admissions |

## Adopted

| Change | Evidence |
| --- | --- |
| Reuse the coordinator process entry for blocking operations. Serialize fresh scheduling on progress and skip redundant containment probes of active phases. Preserve release and inspection ownership. | Architecture, commands/crew/background-ticks.ts:80, crew/at-work.ts:39 and commands/crew/crew-board.ts:99 |
| Order shared writes separately from the existing document turn. Pin Git inputs and recover by ancestry. Keep assignment through deletion and persist delivery before cleanup. | Recovery, publish/merge-back.ts:54, publish/save-attempt.ts:60, crew/actions/deliver-cloud.ts:55 |
| Keep spec identity through placement, prove distinct destinations, test conflicts and admission before delivery. Allow concurrent simulated calls and record actual writes. Exercise a blocked runner and late correction. | Simulator, tests/simulator/plan.ts:47, filling-choices.ts:27, processes.ts:31, cloud-ports.ts:91, crew/pick.ts:97 |

## Not adopted, and why

- A second document lease would contend with the existing main turn in publish/publish.ts:68. Keep it there.
- Separate simulator processes for every pending call would change how existing crash tests kill a tick. Track independent pending calls under the same simulated lifetime instead.
- An extra durable destination receipt would duplicate Git evidence. Keep the delivered worker tip for cleanup and verify Git at the write boundary.
