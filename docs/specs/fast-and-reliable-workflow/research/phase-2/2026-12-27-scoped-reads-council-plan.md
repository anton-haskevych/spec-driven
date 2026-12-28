# Phase 2 persona council on the plan (2026-12-27)

Scope covers named Git reads and keeping local work intact during join and cleanup.
The architecture reviewer traced callers, layers and maintainability. The Git reviewer checked failure reporting and clean code. The task integrity reviewer checked the data model, test quality and code smells.
Inputs were the phase and the recon and preflight notes beside this file. Opinions only.

## Verdicts

| Question | Architecture | Git | Task integrity |
|---|---|---|---|
| What counts as new? | Respect landed heads | Check edits in every folder | Compare ticks and deployment |
| Which checks stay? | Snapshot and per-file holds | Bound queries and surface failures | Validate conditions and evidence |
| First test | Keep committed proof | Observe both runners | Include stale deployment |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| Pass the published folder from commands/join.ts:93. Share bounded scoped reads in workspaces, including historical paths. Cache only immutable answers. Resolve the surviving folder in plan/join-copies.ts. | All three. The scan at plan/tidy-holders.ts:45–53 loses paths and repeats work. The Git reviewer flagged trimming at core/git.ts:15–18. Parse raw status and detect incomplete reads. |
| Use the merge base, or HEAD for crew-confirmed landed work. Keep that predicate out of ordinary join. Load only selected blobs through mainline/committed-files.ts:31–43. | All three. crew/branch-history.ts:19–35 knows about squash merges. |
| Reconcile inherited task and phase completion, evidence and deployment in plan/join.ts and plan/join-tasks.ts. Share that comparison with plan/file-obligations.ts:48–55,76–86. Keep the checked form for matching notes. | All three. plan/join.ts:136 accepts stale deployment independently of tasks. Task integrity flagged the note fallback at plan/join-tasks.ts:51–59. |
| Plan once per fresh tip, skip empty work, protect candidate pointers across local paths and fetched branches. Retain snapshot checks and full-project upkeep. | All three. commands/join-tidy.ts:31–45,63–72 owns the selection. |
| Exercise both runners at tests/join-command.git.test.ts:70,156 and preserve committed evidence. Add a pure case for inherited deployment and fresh disagreement. | All three. Reuse tests/join-tidy.git.test.ts:124–144 for partial holds. |

## Not adopted, and why

- Moving the broad helper into upkeep is unnecessary for this change. Its API also supports tests/board-upkeep.test.ts:67. Named callers will stop using it.
