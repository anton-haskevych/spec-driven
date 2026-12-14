# Phase 2s · Council on the handoff plan

Scope covers a scoped Git handoff and recovery across two forms of caller evidence. Independent Codex reviewers read the recon, preflight and local source before implementation.

- Authority architect reviewed dependency direction, clean architecture and long-term maintainability.
- Recovery engineer reviewed partial effects and duplication.
- Test engineer reviewed clean code, guard visibility and behavior.

## Verdicts

| Question | Authority | Recovery | Tests |
|---|---|---|---|
| Risk | Losing launcher restrictions | Restart after release | Fault consumed at wrong step |
| Change | Pin parent and exact note | Recover original child | Count effects independently |
| Main hazard | Widening authorization | Replaying a send | Missing empty-tail coverage |

## Adopted

| Change | Grounding under skills/spec/tools |
|---|---|
| Keep both capture paths and validate the scoped child before publication | runtime/codex/native-step.ts:46–75,103–121 and phase-binding.ts:77–85 |
| A scoped attempt has its own marker. Prove rejection before retry. Keep prepared refs | runtime/codex/phase-approval.ts:46–87 and commands/phase-send.ts:44–79 |
| Resume release directly after checking publication, use previous cleanup and independent readback | commands/handoff-release.ts:85–119 and runtime/codex/cycle-readers.ts:36–42 |
| Verify joined head without sending again. Separate fault injection and check actor, queue, mirror, successor and child | publish/managed-handoff.ts:188–190 and tests/release-cases.ts:67–90 |

All three accepted with these amendments. No unresolved forks.
