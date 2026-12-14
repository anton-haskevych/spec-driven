# Phase 2g code council · 2026-12-12

Scope covers recovery after losing one of two board replies during a file plan round trip.

- recovery_review owns failure modes and durable data integrity.
- architecture_review owns long-term maintenance, clean architecture and dependency direction.
- test_review owns contract tests, clean code and smells.

Three independent read-only Codex seats reviewed the adjacent recon, preflight, phase entry and cited source together before implementation. No project persona library. No tests, edits or delegation by reviewers.

## Verdicts

| Question | Recovery | Architecture | Tests |
|---|---|---|---|
| Verdict | Approve with amendments | Amend before coding | Amend before implementation |
| What hurts | Blob IDs miss mode changes | A second stamp deletion route could grant excess authority | A stale retry must never become valid |
| Change | Verify the original stamp and exact raw changes | Keep command types out of plan, return a fenced intent | Count pushes at both interruption points and compare surviving card and source |
| Biggest risk | Removing a later registration | Confusing a matching path with the original actor | Index-only drift or phase edits after cleanup |

## Adopted

| Amendment | Why |
|---|---|
| Keep the old retry refused. Reproduce protected files after loss, then assert restored authority through fresh recovery only. | All three. tests/managed-export.test.ts:184–191 omits completion. |
| Compare sole parents and exact raw Git changes including modes, require no prior sessions, reconstruct stamp with original version and observed timestamp. | Recovery and architecture. record/ref.ts:133–143 drops modes, sessions/stamp.ts:46–67,84–89 supplies the expected stamp. |
| Use rollback coverage under lease and after cleanup. Require the original preview and published guard with the live tip. Recheck the index and all targets, guard scratch and verify final bytes. | All three. runtime/writer-state.ts:62–82, runtime/codex/unjoin-guard.ts:37–45 and claims/atomic-file.ts:31–47 have distinct scopes. |
| Keep approval, preview and final replacement at command level. Pass plain evidence, Git and record ports to plan/phase-writer.ts. Only a pinned stamp delete can use writeRecord. | Architecture. commands/managed-export.ts:180–194, technical.md:38–54. No command or native import in plan. |
| Assert one cleanup push after losing deletion and zero after losing cleanup. Exercise changed local phase, hidden staged bytes, stale pins, wrong approval and exact survivors. Record unexpected sync and async runner calls. | Tests and recovery. commands/managed-export.ts:175–197,249–252 distinguishes pending from failed. |

## Not adopted, and why

No review recommendation expands the phase. Keep the coordinator's ledger, installed registration and activation separate. The existing exclusive lease covers cooperating writers only. No claim of protection from arbitrary concurrent filesystem writes.

## Working plan

Return an approved, published standalone file plan to writable local progress exactly once after a lost reply. Prove the two interruption cases on isolated Git first, then add focused validation and recovery with the existing writer pair and record controls. No forks.
