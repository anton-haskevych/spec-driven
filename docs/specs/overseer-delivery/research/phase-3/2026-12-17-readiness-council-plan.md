# Phase 3 readiness council

Scope covers launch prediction, release tracing and the saved revision contract. Inputs were the adjacent recon and preflight, phase guidance and the implementation.

## Verdicts

| Reviewer and responsibility | Risk | Adopted amendment |
|---|---|---|
| Concurrency, layers and architecture | Roster misses uncertain sends | Use crew/ordinary-capacity.ts:46 plus local reservations. Check exclusive and legacy writers using workspaces/coordination.ts:62 and pickup scope. Preserve locked admission. |
| Scheduling and maintainability | Even a completed producer can wait on its consumer’s PR | Follow pr/groups.ts:61 including completed producers. Validate suggestions, project marks and task questions and reuse graph/overlap.ts:15. |
| Contract, clean code and smells | Tests can miss transient writes and confuse selection with launch | Keep read-only plan operations outside runtime/legacy-writer.ts:78 writer leases. Snapshot before preview and test a real refusal. Exclude advice from plan/revision/save.ts:59,101. |

## Not adopted

No generation inference from a reviewing session. All outstanding assignments stay protected until the owner reconciles them. A prediction cannot authorize cleanup. No scope or approval forks.
