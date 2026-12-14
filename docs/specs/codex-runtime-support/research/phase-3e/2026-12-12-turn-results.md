# Phase 3e · assigned turn recovery · rank 10/36 · group S

Private source handoff on feat/r01a26bec-3e over 8e35196918974c05ca51106c1986ee8ee3df9119. Owner session-c881d243, controller session-08d95ce8. Two Codex recon readers and three independent Codex council reviewers completed. See the adjacent [recon](2026-12-12-turn-recon.md), [owner preflight](2026-12-12-turn-preflight.md) and [council](2026-12-12-turn-council-plan.md).

## Result

The private reconnect port recovers an outcome-unknown session only with one trusted WorkerDispatch matching the exact scoped reservation, qualification and actual sent request. A candidate ID alone grants nothing. The observer verifies the named root, sole turn and exact original text and skill through complete bounded history under the existing lease. Authority is sampled again before exact-row recovery. No replay or trial control on adoption. An inaccessible partial history holds the slot. Only an owned session may resume, once per reconnect operation, never with pending archive.

Approval and input require stable observations on the same running turn. The held decision carries the complete saved handle. A later turn permanently supersedes owned work. No decision is inferred, submitted or copied between sessions. Two existing dedicated observation assertions in crew-worker-lifecycle.test.ts and crew-worker-restart.test.ts now require both reads. No registration or suite rules changed.

## Checks

Local evidence is in .git/phase-3e. Reverified all 218 source plan paths and hashes. G audit, release delta and all five integration manifests matched. See audit.md there for transitive effects and fixture boundaries.

| Gate | Result |
|---|---|
| First red | An actual recorded qualified send lost its acknowledgement. Reconnect returned unverified instead of a held wait. |
| Further reds | Stale or mixed attention, later activity, malformed candidate, missing coverage and truncated dispatch. The expanded run found three stale read-count expectations. |
| Focused | 475 passed in 21 files, 2,678 assertions, including 44 new cases |
| Isolated Git | One linked-controller case passed, eight assertions. Fresh local worktree pair, no remote or push, isolated Git identity and recording ports. |
| Typecheck | bun run typecheck passed |
| Unfiltered fast | 4,543 passed in 533 files, 20,278 assertions. Git tripwire armed and silent. |
| Diff | Working and staged whitespace checks required before commit |

## Serialized follow-up and holds

Verify the handoff commit and reconcile the phase tasks and checklist in integration. Keep group S closed to activation. A real caller must retain a trusted record of successful delegation and the actual outbound request independently of the response, then provide the unique record through WorkerReconnectPorts.dispatches. The current lifecycle and restart wrappers require an owned handle. They do not supply this evidence. Never reconstruct it from a thread, a delivery echo or a qualification challenge alone. Consider sharing the wire envelope and qualification predicates with worker-start.ts when that file is available. The existing restart test exceeds the file cap and this change adds no lines to it.

Trusted installed inventory, dispatch capture, native approval and input delivery, worker cleanup, installed S and full pre-PR gates remain pending. No shared state changes, external operations or activation. No jobs left running.
