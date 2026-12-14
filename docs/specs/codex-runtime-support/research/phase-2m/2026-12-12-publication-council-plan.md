# Phase 2m code council · 2026-12-12

Scope covers the real bound caller, approval recovery and two destinations. Inputs are the adjacent recon and preflight and the current source. Three independent read-only Codex reviewers completed before implementation.

- Git recovery reviewer owned durable evidence and race conditions.
- Architecture reviewer owned layers, clean code and maintainability.
- Test reviewer owned observable contracts, fixture quality and code smells.

## Verdicts

| Question | Git recovery | Architecture | Tests |
|---|---|---|---|
| Risk | Rebuilt destination differs | Native marker blocks restart | Last refspec hides sends |
| Change | Persist prepared SHA | Explicit publication-only call | Full argv and fresh clone |
| Red | Lose push reply and immediate readback | Replay note with no send | Confirm actual publication too |

## Adopted

| Change | Evidence under skills/spec/tools |
|---|---|
| Save the exact destination with one exclusive attempt and revalidate old consent before a single fresh retry. Missing reply permits inspection only. | publish/managed-handoff.ts:163, commands/handoff-intent.ts:92, runtime/codex/pre-send-recovery.ts:159 |
| Keep commands responsible for publication, adapters for approved turns and saved note. Distinguish receipts from release. Keep nativeEntry closed on a marker except verified recovery. | runtime/codex/native-execute-entry.ts:23 and phase-dispatch.ts:14 |
| Verify exact saved note and pending attempt before reconciliation. Test independent receiver, all three plan/policy combinations and actual effects. | runtime/codex/phase-note.ts:191, tests/shared-phase-fixture.ts:49, plan/read-plans.ts:65 |

## Not adopted

No conflicting recommendations. No forks.

## Working plan

One recoverable publication through the bound handoff request. First assert the separate protected note question after confirmed pickup. Verify no code send until a second decision. Lose a successful atomic reply and immediate readback, then recover via a new request. Prove fresh rejection approval, replay refusal and ambiguous absence. Check fresh receiver and stable original claim in each case. Keep all work in one caller change.
