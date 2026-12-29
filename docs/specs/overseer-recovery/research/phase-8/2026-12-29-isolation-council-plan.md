# Phase 8 council on the plan (2026-12-29)

Scope covers concurrent workspace reads and cloud launch recovery.
The architecture reviewer traced scheduling across layers for maintainability.
The cache reviewer examined races, data ownership and clean code.
The dispatch reviewer challenged recovery, duplicate effects and test blind spots.
Inputs were the adjacent preflight and caller trace and the phase 8 prose.

## Verdicts

| Question | Architecture | Cache | Dispatch |
| --- | --- | --- | --- |
| Scope | Keep the full graph | Separate membership and file evidence | Keep unrelated work eligible |
| Recovery | One destination rule | Reconcile even before placement save | Verify origin independently of cleanup |

## Adopted

| Change | Evidence at the assigned base |
| --- | --- |
| Use the hub's increasing lease epoch for cache writes. List membership separately, retry incomplete reads and check affected paths after placement. | Cache reviewer, hub/lease.ts:13–19 and workspaces/scan.ts:53. Comparing rows misses a delete followed by recreation. |
| Preserve graph usage counts. Check uncertainty inside selection for continuations, moves and coordinated starts. Keep a failed listing explicit. | Architecture reviewer, graph/overlap.ts:19, commands/crew/tick-selection.ts:109 and board/load.ts:160. A missing ready row need not prevent a retry. |
| Keep the gate and use an explicit pre-issue outcome. Require the same profile through admission. Check branch and claim independently, including a crash settled by another crew. | Dispatch reviewer, crew/actions/launch-cloud.ts:34, crew/rules/worker-life.ts:34 and commands/crew/cloud-ports.ts:163. A swept row does not prove absence. |
| Test the caller across placement as well as the simulator across loss of a reply. | tests/cloud-refills.test.ts:55 replaces both placement and request. |

## Not adopted

- Replaying a named request from a row alone would lose its instructions. crew/launch-ports.ts:12 keeps those only for the launching process. Preserve the hold when the original request cannot be reconstructed.
- No new graph usage threshold or copy of overlap rules. graph/overlap.ts:19 already counts all open nodes. A targeted regression should protect the scope passed to it.
