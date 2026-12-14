# Phase 3e · code council on assigned turn recovery · 2026-12-12

Scope is one worker reconnect across lost acknowledgement and restart, with exact attention routing.

- recovery, distributed systems reviewer for leased authority, races and maintainability.
- protocol, native protocol architect for attention, layers and clean architecture.
- regression, test engineer for clean code, smells and isolation.

Inputs were the adjacent turn recon, owner preflight and the actual source seam. Three independent Codex seats ran together. All completed read-only review before coding.

## Verdicts

| Question | recovery | protocol | regression |
|---|---|---|---|
| Verdict | Amend before coding | Conditional approval | Amend before coding |
| What hurts | A precomputed proof can race a fresh reservation | Initial attention skips freshness and mixed flags collapse | Fixture current and captured capacity can diverge |
| Concrete change | Validate under recovery-specific refresh, no receipt or control | Require a sole oldest user input and two consistent active observations | Independent clones, unique native ID, count evidence factories |
| First failure | Qualification before failed send | Later human turn with same timestamp | Qualification without an outbound request |

## Adopted

| Change | Why |
|---|---|
| Require separate qualified binding and captured actual send, both immutable snapshots. Challenge-only tests include failed final recheck. | worker-start.ts:201–206 has a genuine gap after delegation. |
| Limit partial discovery to reads. Verify named root and full candidate under leased recoverWorkerLaunch, bracket with fresh authority, then inspect under ordinary lease. Never forward control on adoption. | reservations.ts:137–154 compares the exact row but does not refresh native facts. worker-reconnect.ts:40 constructs evidence eagerly. |
| Require sole oldest input across pages, preserve ordinary report semantics. Reject mixed flags, stale or non-running approval and input. Supersession wins, late error suppresses completion. | worker-observe.ts:109–110,125–151,193–205 and tests/codex-worker-observe.test.ts:82–96,220–232. |
| Use scoped controllers, actual send loss, independent snapshots, competing recovery and same-timestamp drift. | tests/crew-world-schedule-fixture.ts:68–72,97–104 and crew-tick-fixture.ts:62–69 clone separate state. |

## Not adopted, and why

No conflicting reviewer recommendations. A native answer transport and durable dispatch producer are outside the assigned files. The held decision routes attention by complete handle and never supplies an answer. Record the integration gap for the serialized owner.
