# Phase 2 revision council, 2026-12-17

Scope covers the plan view, batch changes, priority and safe publication. Inputs were the phase plan, recon and preflight beside this note. Three independent read-only reviewers participated.

- Domain architect reviewed layers and clean architecture around identity.
- Reliability engineer reviewed recovery and long-term maintainability.
- Behavioral test engineer reviewed smells and clean code in fixtures and assertions.

## Verdicts

| Question | Domain | Reliability | Tests |
|---|---|---|---|
| Main risk | ID reuse | Lost publication evidence | Inherited approval |
| Change | Preserve origin and question mapping | Keep recovery beyond board acceptance | Reload and exercise a real gate |
| First test | Distinguish answered gates | Remove board access | Contradict frozen tick, include deployment consumer |

## Adopted

| Change | Evidence |
|---|---|
| Test approval state, incoming deployment edges, conflicting ticks and missing record before writing | context/board-lines.ts:20 and plan/read-plans.ts:41 |
| Protect identities and distinguish unanswered questions from completed evidence | plan/join-tasks.ts:21, plan/ops/add.ts:49 and questions/gate.ts:7 |
| Check for ambiguous question targets, including collisions | questions/read.ts:6 and questions/plans.ts:61 |
| Keep confirmation separate from pending intents, exercise a tick during retry | record/outbox.ts:161 and tests/fake-ref.ts:64 |

## Not adopted, and why

No conflicting verdicts. The record queue alone cannot keep guidance recovery evidence after acknowledgement (record/replay.ts:22).
